import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { crearMotor } from './diplomacia.js?v=112';   // motor diplomático sin conexión (sube su ?v= junto con V)

// ---------- Constantes ----------
const R = 100;                     // radio del globo (100 unidades = 6371 km)
const KM = R / 6371;               // unidades por km
const EX = 0;                      // relieve sin desplazar: el sombreado ya lo muestra y evita solapes entre niveles de teselas
const ZMAX = 20;                   // zoom máximo
const FOV = 30;
const V = 'v=112';
const $ = id => document.getElementById(id);
const MOVIL = matchMedia('(max-width:700px),(max-height:500px) and (pointer:coarse)');   // misma condición que en index.html
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => n == null ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: d });
const deg = THREE.MathUtils.degToRad;

// ---------- Carga con progreso ----------
let got = 0, done = 0, total = 0;
function progress(label) {
  $('lp').style.width = Math.min(100, done / total * 100) + '%';
  $('lt').textContent = `${label} · ${(got / 1048576).toFixed(1)} MB recibidos`;
}
async function fetchBytes(url, quiet) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  if (quiet) return r.blob();
  const rd = r.body.getReader(), parts = [];
  for (;;) {
    const { done: d, value } = await rd.read();
    if (d) break;
    parts.push(value); got += value.length; progress('Descargando ' + url.split('?')[0]);
  }
  done++; progress('Descargado ' + url.split('?')[0]);
  return new Blob(parts);
}
async function loadImg(url, quiet) {
  const img = new Image();
  img.src = URL.createObjectURL(await fetchBytes(url, quiet));
  await img.decode();
  return img;
}
const loadJSON = async url => JSON.parse(await (await fetchBytes(url + '?' + V)).text());
// Los vectores viajan como PNG: sus bytes van en los canales RGB (alfa opaco)
async function loadVec(url, len) {
  const px = pixels(await loadImg(url + '?' + V)), b = new Uint8Array(len);
  for (let i = 0, j = 0; j < len; i += 4) { b[j++] = px[i]; if (j < len) b[j++] = px[i + 1]; if (j < len) b[j++] = px[i + 2]; }
  return new Uint16Array(b.buffer);
}

// ---------- Escena ----------
const canvas = $('gl');
// Perfil ligero (móviles y equipos con poca memoria): sin antialiasing, menos resolución, menos teselas y atlas en memoria y
// teselas de color a 512 px. Los móviles cierran la pestaña (y la página se recarga) si se pasa de su memoria
const LIGERO = matchMedia('(pointer: coarse)').matches || matchMedia('(max-width: 700px)').matches || (navigator.deviceMemory || 8) <= 4;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LIGERO, alpha: true, powerPreference: LIGERO ? 'low-power' : 'default' });
renderer.setPixelRatio(Math.min(devicePixelRatio, LIGERO ? 1.5 : 2));
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const big = renderer.capabilities.maxTextureSize >= 8192 && Math.min(screen.width, screen.height) > 600;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, .05, 2000);

const VEC = ['fronteras', 'costas', 'rios_0', 'rios_1', 'carreteras_0', 'carreteras_1', 'carreteras_2', 'carreteras_3'];
const files = [`relieve_${big ? '8k' : '4k'}.webp`, 'alturas.png', 'ids.png', 'paises.json', 'infraestructuras.json', 'datos_paises.json', 'teselas.json', 'vec/tam.json', 'ids_fino.png'];
total = files.length + VEC.length + 5;
const base = await Promise.all(files.map(f => f.endsWith('.json') ? loadJSON(f) : loadImg(f)));
const TAM = base[7];
const loaded = [...base.slice(0, 7), ...await Promise.all(VEC.map(v => loadVec(`vec/${v}.png`, TAM[v])))];
const [imRel, imH, imIds, DATA, INFRA, NAC, TILES] = loaded;
const ENER = await loadJSON('energia.json');
const CIU = await loadJSON('ciudades.json');
const COMB = await loadJSON('combate.json');
const NUCLEOS = (await loadJSON('nucleos.json')).nucleos.map(([x, y, nombre, icono, clase, rango, zoom, detalle]) => ({ x, y, nombre, icono, clase, rango, zoom, detalle, nucleo: true }));
const ALIANZAS = await loadJSON('alianzas.json');
const DIPLO_KB = await loadJSON('diplomacia.json');
const LINES = Object.fromEntries(VEC.map((v, i) => [v, loaded[7 + i]]));

const PAISES = DATA.paises;
const byId = new Map(PAISES.map(p => [p.id, p]));
const SOB = new Map(NAC.paises.map(p => [p.id, p]));
const GIDX = new Map(NAC.paises.map((p, i) => [p.id, i + 1]));
const groupOf = o => GIDX.get(byId.get(o)?.jug) || 0;
const mainFeat = iso => PAISES.find(p => p.iso === iso) || PAISES.filter(p => p.jug === iso).sort((a, b) => b.km2_tierra - a.km2_tierra)[0];

function pixels(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height).data;
}
// Alturas en CPU (para líneas, puntos y etiquetas)
const HW = imH.width, HH = imH.height, hpx = pixels(imH);
const HM = new Float32Array(HW * HH);
for (let i = 0; i < HW * HH; i++) HM[i] = (hpx[i * 4] * 256 + hpx[i * 4 + 1]) / 65535 * DATA.alturas.max_m;
function hAt(u, v) { // metros, vecino más cercano (igual que el sombreador)
  const x = Math.min(HW - 1, Math.max(0, Math.floor(u * HW))), y = Math.min(HH - 1, Math.max(0, Math.floor(v * HH)));
  return HM[y * HW + x];
}
// De quién es cada punto: territorio (o) y zona (z), 16 bits por celda (z en los bits 12-13). ids.png tiene celdas de ~10 km; las de
// frontera o costa (bit 15) llevan su detalle de 8 x 8 (~1,2 km) en ids_fino.png (pipeline/scripts/ids_fino.py). Sin él, Melilla
// era marroquí, un punto de Andorra podía caer en Francia y Mónaco o Gibraltar no existían
const IW = imIds.width, IH = imIds.height, IDS = new Uint16Array(IW * IH), FN = 8;
const empaqueta = (q, i) => q[i] | q[i + 2] << 8 | Math.round(q[i + 1] / 60) << 12;
{ const q = pixels(imIds); for (let i = 0; i < IDS.length; i++) IDS[i] = empaqueta(q, i * 4); }
const [FINO_C, FINO] = (() => {   // celdas con detalle, en orden, y sus bloques
  const im = base[8], q = pixels(im), W = im.width, col = W / FN, cab = Math.ceil(IDS.length / 8 / (W * 3)), C = [];
  for (let k = 0; k < IDS.length; k++) { const b = k >> 3; if (q[Math.floor(b / 3) * 4 + b % 3] >> (7 - (k & 7)) & 1) { IDS[k] |= 0x8000; C.push(k); } }
  const F = new Uint16Array(C.length * FN * FN);
  for (let n = 0; n < C.length; n++) { const y0 = cab + Math.floor(n / col) * FN, x0 = n % col * FN; for (let y = 0; y < FN; y++) for (let x = 0; x < FN; x++) F[(n * FN + y) * FN + x] = empaqueta(q, ((y0 + y) * W + x0 + x) * 4); }
  return [Uint32Array.from(C), F];
})();
function idAt(u, v) {
  const X = Math.max(0, Math.min(IW * FN - 1, Math.floor(u * IW * FN))), Y = Math.max(0, Math.min(IH * FN - 1, Math.floor(v * IH * FN))), k = Math.floor(Y / FN) * IW + Math.floor(X / FN);
  let c = IDS[k];
  if (c & 0x8000) { let a = 0, b = FINO_C.length - 1; while (a < b) { const m = (a + b) >> 1; if (FINO_C[m] < k) a = m + 1; else b = m; } c = FINO[(a * FN + Y % FN) * FN + X % FN]; }
  return { o: c & 4095, z: c >> 12 & 3 };
}
const terrCiudad = c => c[6] || idAt(c[0], c[1]).o;   // territorio de una ciudad de CIU.ciudades
// (u,v) normalizados (v desde arriba) -> punto 3D, igual que SphereGeometry
function toXYZ(u, v, lift = 0) {
  const phi = u * Math.PI * 2, th = v * Math.PI, r = R + hAt(u, v) / 1000 * KM * EX + lift;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(th) * r, Math.cos(th) * r, Math.sin(phi) * Math.sin(th) * r);
}
function toUV(p) {
  const n = p.clone().normalize();
  const th = Math.acos(THREE.MathUtils.clamp(n.y, -1, 1));
  let phi = Math.atan2(n.z, -n.x); if (phi < 0) phi += Math.PI * 2;
  return [phi / (Math.PI * 2), th / Math.PI];
}
const uvToLonLat = (u, v) => [u * 360 - 180, 90 - v * 180];
const lonLatToUV = (lon, lat) => [(lon + 180) / 360, (90 - lat) / 180];

// ---------- Texturas ----------
const maxAniso = renderer.capabilities.getMaxAnisotropy();
function tex(img, nearest) {
  const t = new THREE.Texture(img);
  t.anisotropy = maxAniso;
  if (nearest) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true; return t;
}
const T = { rel: tex(imRel), ids: tex(imIds, true), hgt: tex(imH, true) };
// Paleta: color por territorio (RGB) y grupo soberano (A)
const PAL = [[222, 132, 110], [236, 196, 106], [150, 190, 120], [120, 168, 200], [190, 150, 200], [238, 160, 150], [180, 200, 140], [230, 170, 100], [150, 200, 196], [210, 190, 150]];
const palData = new Uint8Array(512 * 4);
const palTex = new THREE.DataTexture(palData, 512, 1); palTex.magFilter = palTex.minFilter = THREE.NearestFilter;
function pintaPaleta() {   // también al conquistar: el territorio conquistado toma el color y el grupo del conquistador
  for (const p of PAISES) {
    const sob = p.jug && mainFeat(p.jug), c = PAL[((sob || p).color || 1) % PAL.length];
    palData.set([c[0], c[1], c[2], groupOf(p.id)], p.id * 4);
  }
  palTex.needsUpdate = true;
}
pintaPaleta();

// Niebla de exploración: máscara equirectangular (0 = sin descubrir, 255 = descubierto). Tu país se descubre entero
// al empezar; tus unidades descubren lo que ven al moverse. Se aplica en el globo, las líneas y los puntos.
const NW = 2048, NH = 1024, NIEBLA = new Uint8Array(NW * NH);
const nieblaTex = new THREE.DataTexture(NIEBLA, NW, NH, THREE.RedFormat);
nieblaTex.magFilter = nieblaTex.minFilter = THREE.LinearFilter; nieblaTex.wrapS = THREE.RepeatWrapping; nieblaTex.needsUpdate = true;
// GLSL: luz de la niebla (0..1) para una dirección del globo; con niebla apagada, 1
const GLSL_NIEBLA = `
float luzNiebla(vec3 p){
  if(nieblaOn < .5) return 1.;
  vec3 n = normalize(p); float u = atan(n.z, -n.x)/6.2831853; if(u < 0.) u += 1.;
  return texture2D(niebla, vec2(u, acos(clamp(n.y, -1., 1.))/3.1415927)).r;
}`;

// ---------- Sombreador común del globo y de las teselas ----------
const shared = {
  pal: { value: palTex }, hgt: { value: T.hgt }, sel: { value: 0 }, hov: { value: 0 }, mode: { value: 0 }, sky: { value: 1 },
  niebla: { value: nieblaTex }, nieblaOn: { value: 0 }
};
const VERT = `
uniform sampler2D hgt; uniform vec4 rect;
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main(){
  vUv = uv;
  vec2 g = vec2(rect.x + uv.x*rect.z, rect.y + (1.-uv.y)*rect.w);
  vec4 h = texture2D(hgt, vec2(g.x, 1.-g.y));
  float m = (h.r*255.*256. + h.g*255.)/65535.*8800.;
  vN = normalize(position);
  vec3 p = vN * (${R.toFixed(1)} + m/1000.*${KM.toFixed(6)}*${EX.toFixed(1)});
  vec4 w = modelMatrix*vec4(p,1.); vW = w.xyz;
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
const FRAG = `
uniform sampler2D map, ids, pal, niebla; uniform vec2 px; uniform float sel, hov, mode, sky, nieblaOn;
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
${GLSL_NIEBLA}
float own(vec2 p){ vec4 t=texture2D(ids,p); return floor(t.r*255.+.5)+floor(t.b*255.+.5)*256.; }
float zon(vec2 p){ return floor(texture2D(ids,p).g*255./60.+.5); }
vec4 palOf(float o){ return texture2D(pal, vec2((o+.5)/512., .5)); }
float grp(vec2 p){ return floor(palOf(own(p)).a*255.+.5); }
bool isSel(vec2 p){ return sel>0. && abs(grp(p)-sel)<.5; }
bool air(vec2 p){ float z=zon(p); return isSel(p) && (z>2.5 || (z>.5&&z<1.5)); }
void main(){
  vec3 rel = texture2D(map, vUv).rgb;
  float o = own(vUv), z = zon(vUv);
  vec4 pc = palOf(o);
  bool water = rel.b > rel.r + .12 && rel.b > rel.g;
  vec3 c = rel;
  if(mode < .5){
    float l = dot(rel, vec3(.3,.59,.11));
    if(z > 2.5 && !water) c = pc.rgb*(.62 + .55*l);
    else { c = rel*.78; if(z>.5&&z<1.5) c = mix(c, pc.rgb, .42); else if(z>1.5&&z<2.5) c = mix(c, pc.rgb, .17); }
  }
  float g = floor(pc.a*255.+.5);
  if(hov > 0. && abs(g-hov) < .5 && z > 2.5) c += .07;
  if(isSel(vUv)){
    vec3 a = vec3(1.,.48,.18);
    if(z > 2.5) c = mix(c, a, .16) + .04;
    else if(z>.5&&z<1.5) c = mix(c, a, .45);
    else { float s = step(.5, fract((gl_FragCoord.x+gl_FragCoord.y)/14.)); c = mix(c, a, .12+.12*s); }
    vec2 dx = vec2(px.x*1.5,0.), dy = vec2(0.,px.y*1.5);
    if(!isSel(vUv+dx)||!isSel(vUv-dx)||!isSel(vUv+dy)||!isSel(vUv-dy)) c = mix(c, vec3(1.,.62,.3), .85);
    else if(sky > .5 && air(vUv) && (!air(vUv+dx)||!air(vUv-dx)||!air(vUv+dy)||!air(vUv-dy))) c = mix(c, vec3(.5,.9,1.), .9);
  }
  float lim = max(0., dot(vN, normalize(cameraPosition - vW)));
  c *= .72 + .28*lim;
  // El terreno sin descubrir se ve igual que el descubierto (decisión de Miguel, 18-12-2026): la niebla solo oculta
  // instalaciones y tropas enemigas, no oscurece el mapa
  gl_FragColor = vec4(c, 1.);
}`;
function globeMat(map, ids, rect, pxs, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: map }, ids: { value: ids }, rect: { value: new THREE.Vector4(...rect) }, px: { value: new THREE.Vector2(pxs, pxs) } },
    vertexShader: VERT, fragmentShader: FRAG, ...extra
  });
}
const globe = new THREE.Mesh(new THREE.SphereGeometry(R, 512, 256), globeMat(T.rel, T.ids, [0, 0, 1, 1], 1 / IW));
scene.add(globe);

// Atmósfera
const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.035, 96, 48), new THREE.ShaderMaterial({
  side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(normalMatrix*normal); vec4 w=modelViewMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*w; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vW; void main(){ float k=pow(max(0., .72-dot(normalize(-vW), -vN)), 2.4); gl_FragColor=vec4(vec3(.35,.6,1.)*k*1.6, k); }`
}));
scene.add(atm);

// ---------- Teselas de detalle (L1 = 16 384 px, L2 = 32 768 px, L3 = 65 536 px de ancho, solo tierra) ----------
const tileSet = {}; for (const k in TILES.niveles) tileSet[k] = new Set(TILES.niveles[k].teselas);
// Las teselas van en atlas de 4×4 (4096 px): se descarga el atlas una vez y se recorta cada tesela
const atlases = new Map();
function atlas(L, bx, by) {
  const k = `${L}_${bx}_${by}`;
  if (!atlases.has(k)) atlases.set(k, Promise.all([loadImg(`a/${k}.webp?${V}`, true), loadImg(`a/${k}.png?${V}`, true)]));
  if (atlases.size > (LIGERO ? 2 : 16)) atlases.delete(atlases.keys().next().value);
  return atlases.get(k);
}
function crop(img, x, y, lado = TILES.ts) {   // lado < ts: la tesela de color se reduce (la de ids, nunca: sus píxeles son datos)
  const c = document.createElement('canvas'); c.width = c.height = lado;
  c.getContext('2d').drawImage(img, x * TILES.ts, y * TILES.ts, TILES.ts, TILES.ts, 0, 0, lado, lado); return c;
}
async function tileImgs(L, x, y) {
  const [a, b] = await atlas(L, x >> 2, y >> 2);
  return [crop(a, x & 3, y & 3, LIGERO ? TILES.ts / 2 : TILES.ts), crop(b, x & 3, y & 3)];
}
const cache = new Map(); let inflight = 0; const queue = [];
const segs = { 1: 48, 2: 24, 3: 12 };
function tileMesh(L, x, y) {
  const n = TILES.niveles[L], u0 = x / n.nx, du = 1 / n.nx, v0 = y * TILES.ts / n.alto, dv = Math.min(TILES.ts, n.alto - y * TILES.ts) / n.alto;
  const geo = new THREE.SphereGeometry(R, segs[L], segs[L], u0 * Math.PI * 2, du * Math.PI * 2, v0 * Math.PI, dv * Math.PI);
  const ent = { L, mesh: null, used: performance.now() };
  cache.set(`${L}/${x}_${y}`, ent);
  queue.push(async () => {
    try {
      const [a, b] = await tileImgs(L, x, y);
      const m = globeMat(tex(a), tex(b, true), [u0, v0, du, dv], 1 / TILES.ts, { polygonOffset: true, polygonOffsetFactor: -1 * L, polygonOffsetUnits: -4 * L });
      ent.mesh = new THREE.Mesh(geo, m); ent.mesh.renderOrder = L; ent.mesh.visible = false; scene.add(ent.mesh);
    } catch (e) { console.warn('tesela', L, x, y, e.message); }
  });
  pump();
}
function pump() {
  while (inflight < (LIGERO ? 3 : 6) && queue.length) { inflight++; queue.shift()().finally(() => { inflight--; pump(); }); }
}
function evict() {
  const [max, queda] = LIGERO ? [40, 30] : [140, 110];
  if (cache.size < max) return;
  const old = [...cache.entries()].filter(([, e]) => e.mesh && !e.mesh.visible).sort((a, b) => a[1].used - b[1].used);
  for (const [k, e] of old.slice(0, cache.size - queda)) {
    scene.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh.material.uniforms.map.value.dispose(); e.mesh.material.uniforms.ids.value.dispose(); e.mesh.material.dispose(); cache.delete(k);
  }
}

// ---------- Cámara (siempre cenital sobre el punto que miras) ----------
const S = { view: 'rel', lon: 0, lat: 25, zoom: 1, sel: 0, jugador: null, roads: false, riv: true, air: false, port: false, skyOn: true, labels: true, cities: false, urb: true, ind: true, infoOff: false, uOff: {}, tiempo: null };
let anim = null, dirty = true, movido = false;   // dirty: hay que repintarlo todo; movido: solo han cambiado las unidades o los daños
// Inercia: el giro sigue tras soltar y el zoom de la rueda se suaviza, ambos frenando hasta pararse
const SUAVE = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const INER = { vlon: 0, vlat: 0, zt: null, zx: 0, zy: 0, t: 0 };
const T_GIRO = 260, T_ZOOM = 110;   // constantes de tiempo en ms (más alto = desliza más)
const VMAX = .12;                  // velocidad máxima de la inercia a zoom 1, en grados/ms
function parar() { anim = null; INER.vlon = INER.vlat = 0; INER.zt = null; }
const fitDist = () => R * 1.12 / Math.sin(deg(Math.min(FOV, FOV * camera.aspect) / 2));
const alt = () => (fitDist() - R) / S.zoom;
function applyCam() {
  S.zoom = Math.max(1, Math.min(ZMAX, S.zoom)); S.lat = Math.max(-85, Math.min(85, S.lat));
  S.lon = ((S.lon + 540) % 360) - 180;
  const [u, v] = lonLatToUV(S.lon, S.lat);
  const d = R + alt();
  const n = toXYZ(u, v).normalize();
  camera.position.copy(n).multiplyScalar(d);
  camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0);
  camera.near = Math.max(.02, alt() * .2); camera.far = d + R * 2; camera.updateProjectionMatrix();
  $('z').value = Math.log(S.zoom); $('zv').textContent = (Math.round(S.zoom * 10) / 10) + 'x';
  for (const o of Object.values(LAYER)) o.visible = o.userData.on();
  nuZoom.value = S.zoom;
  for (const m of lineMats) m.resolution.set(innerWidth, innerHeight);
  dirty = true; snap();
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; applyCam(); }
function animateTo(t) {
  parar();
  const from = { lon: S.lon, lat: S.lat, zoom: S.zoom }, t0 = performance.now();
  let dl = t.lon - from.lon; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
  const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 900;
  anim = now => {
    const k = Math.min(1, (now - t0) / dur), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    S.lon = from.lon + dl * e; S.lat = from.lat + (t.lat - from.lat) * e;
    // efecto de vuelo: aleja un poco a mitad de camino
    const zf = Math.exp(Math.log(from.zoom) + (Math.log(t.zoom) - Math.log(from.zoom)) * e);
    S.zoom = zf / (1 + Math.sin(Math.PI * e) * Math.min(1.5, Math.abs(dl) / 60 + Math.abs(t.lat - from.lat) / 60));
    if (k === 1) { anim = null; S.zoom = t.zoom; }
    applyCam();
  };
}
function focusBox(b) { // caja [u0,v0,u1,v1]
  const [lon0, lat1] = uvToLonLat(b[0], b[1]), [lon1, lat0] = uvToLonLat(b[2], b[3]);
  const lat = (lat0 + lat1) / 2, lon = (lon0 + lon1) / 2;
  const w = deg(Math.max((lon1 - lon0) * Math.cos(deg(lat)), (lat1 - lat0) * Math.max(1, 1 / camera.aspect))) * R; // ancho en unidades
  const a = w * 1.25 / (2 * Math.tan(deg(FOV / 2)) * Math.min(1, camera.aspect));
  const zoom = Math.max(1, Math.min(ZMAX, (fitDist() - R) / Math.max(a, .01)));
  animateTo({ lon, lat, zoom });
}

// ---------- Líneas vectoriales ----------
const lineMats = [];
// Inyecta la niebla en un material de Three.js: los puntos (instalaciones) sin descubrir no se dibujan.
// Las líneas ya no se oscurecen: sin «ocultar» el material queda tal cual
function conNiebla(m, ocultar, segmentos) {
  if (!ocultar) return m;
  m.onBeforeCompile = sh => {
    sh.uniforms.niebla = shared.niebla; sh.uniforms.nieblaOn = shared.nieblaOn;
    sh.vertexShader = 'varying vec3 vNieblaP;\n' + sh.vertexShader.replace(/void main\(\)\s*\{/, m => m + (segmentos
      ? '\n vNieblaP = (position.y < 0.5) ? instanceStart : instanceEnd;' : '\n vNieblaP = position;'));
    sh.fragmentShader = 'uniform sampler2D niebla; uniform float nieblaOn; varying vec3 vNieblaP;' + GLSL_NIEBLA + '\n'
      + sh.fragmentShader.replace(/\}\s*$/, ocultar ? ' if(luzNiebla(vNieblaP) < .5) discard;\n}' : ' gl_FragColor.rgb *= mix(.22, 1., luzNiebla(vNieblaP));\n}');
  };
  m.customProgramCacheKey = () => `niebla-${ocultar ? 1 : 0}-${segmentos ? 1 : 0}`;
  return m;
}
function lineLayer(name, color, width, lift, on) {
  const q = LINES[name], n = q.length / 4, pos = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = toXYZ(q[i * 4] / 65535, q[i * 4 + 1] / 65535, lift), b = toXYZ(q[i * 4 + 2] / 65535, q[i * 4 + 3] / 65535, lift);
    pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
  }
  let obj;
  if (width) {
    const g = new LineSegmentsGeometry(); g.setPositions(pos);
    const m = conNiebla(new LineMaterial({ color, linewidth: width, transparent: true, opacity: .95 }), false, true); lineMats.push(m);
    obj = new LineSegments2(g, m);
  } else {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    obj = new THREE.LineSegments(g, conNiebla(new THREE.LineBasicMaterial({ color, transparent: true, opacity: .85 }), false));
  }
  obj.renderOrder = 5; obj.frustumCulled = false; obj.userData.on = on; scene.add(obj); return obj;
}
const LAYER = {
  costa: lineLayer('costas', 0x1d2b3a, 0, .015, () => S.view === 'pol' && S.zoom >= 2.5),
  rios1: lineLayer('rios_1', 0x5a9fd0, 0, .02, () => S.riv && S.zoom >= 4),
  rios0: lineLayer('rios_0', 0x4f97cf, 1.6, .02, () => S.riv && S.zoom >= 1.5),
  car2: lineLayer('carreteras_2', 0xe8dcc4, 0, .03, () => S.roads && S.zoom >= 5),
  car1: lineLayer('carreteras_1', 0xffe6a8, 0, .03, () => S.roads && S.zoom >= 2.5),
  car3: lineLayer('carreteras_3', 0x7cd0ff, 0, .03, () => S.roads && S.zoom >= 2.5),
  car0: lineLayer('carreteras_0', 0xffb931, 1.8, .035, () => S.roads),
  front: lineLayer('fronteras', 0x2a1f1f, 1.4, .04, () => true),
};

// ---------- Aeropuertos y puertos ----------
// Iconos dibujados como vectores: insignia de color con borde blanco y sombra
function icon(kind, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
  g.fillStyle = bg; g.beginPath();
  if (kind === 'port') { g.roundRect(12, 12, 104, 104, 26); } else g.arc(64, 64, 52, 0, 7);
  g.fill(); g.shadowColor = 'transparent';
  g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  if (kind === 'port') { // ancla
    g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.arc(64, 36, 9, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(64, 46); g.lineTo(64, 96); g.moveTo(44, 58); g.lineTo(84, 58); g.stroke();
    g.beginPath(); g.arc(64, 70, 28, deg(25), deg(155)); g.stroke();
    g.beginPath(); g.moveTo(34, 80); g.lineTo(38, 92); g.lineTo(46, 82); g.fill();
  } else { // avión visto desde arriba
    g.beginPath();
    g.moveTo(64, 22); g.bezierCurveTo(70, 22, 71, 30, 71, 38); g.lineTo(71, 54); g.lineTo(104, 72); g.lineTo(104, 80);
    g.lineTo(71, 70); g.lineTo(70, 90); g.lineTo(82, 99); g.lineTo(82, 105); g.lineTo(64, 100); g.lineTo(46, 105); g.lineTo(46, 99);
    g.lineTo(58, 90); g.lineTo(57, 70); g.lineTo(24, 80); g.lineTo(24, 72); g.lineTo(57, 54); g.lineTo(57, 38);
    g.bezierCurveTo(57, 30, 58, 22, 64, 22); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = maxAniso; return t;
}
function pointsLayer(list, kind, bg, size, on) {
  const p = new Float32Array(list.length * 3);
  list.forEach((a, i) => { const w = toXYZ(a.x, a.y, .08); p.set([w.x, w.y, w.z], i * 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = conNiebla(new THREE.PointsMaterial({ size, sizeAttenuation: false, map: bg ? icon(kind, bg) : null, transparent: true, alphaTest: .05, depthWrite: false }), true);
  const o = new THREE.Points(g, m); o.renderOrder = 6; o.frustumCulled = false; o.userData = { list, on, port: kind === 'port' }; scene.add(o); return o;
}
// --- Nombres en español: aeropuertos, puertos e industria vienen de fuentes en inglés. Se traduce el tipo de instalación
// y, si está junto a una ciudad, se usa su nombre en español (Natural Earth): «Seville Airport» → «Aeropuerto de Sevilla»
const CIU_REJ = new Map();
CIU.ciudades.forEach(([u, v, nombre, pob]) => { const k = Math.floor(u * 360) + ',' + Math.floor(v * 180); (CIU_REJ.get(k) || CIU_REJ.set(k, []).get(k)).push([u, v, nombre, pob]); });
function ciudadEs(u, v, km = 30) {
  let mejor = null, bd = km; const x = Math.floor(u * 360), y = Math.floor(v * 180), cl = Math.max(.2, Math.cos((.5 - v) * Math.PI));
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of CIU_REJ.get((x + i) + ',' + (y + j)) || []) {
    const d = Math.hypot((c[0] - u) * 40030 * cl, (c[1] - v) * 20015); if (d < bd) { bd = d; mejor = c[2]; }
  }
  return mejor;
}
const TRAD = [
  [/^(.*?)\s+International Airport$/i, 'Aeropuerto internacional de $C'], [/^(.*?)\s+(?:Regional |Municipal |County )?Airport$/i, 'Aeropuerto de $C'],
  [/^(.*?)\s+Air Force Base$/i, 'Base aérea de $1'], [/^(.*?)\s+Air ?Base$/i, 'Base aérea de $1'], [/^Naval Air Station\s+(.*)$/i, 'Base aeronaval de $1'],
  [/^(.*?)\s+(?:Airfield|Aerodrome|Airstrip)$/i, 'Aeródromo de $1'], [/^(.*?)\s+Heliport$/i, 'Helipuerto de $1'],
  [/^(.*?)\s+(?:Oil )?Refinery$/i, 'Refinería de $1'], [/^Refinery\s+(.*)$/i, 'Refinería de $1'], [/^(.*?)\s+(?:oil ?field|Oilfield)s?$/i, 'Campo petrolífero de $1'],
  [/^(.*?)\s+(?:natural )?gas ?field$/i, 'Yacimiento de gas de $1'], [/^(.*?)\s+LNG(?: terminal| Terminal)?$/i, 'Terminal de GNL de $1'], [/^(.*?)\s+Field$/i, 'Yacimiento de $1'],
  [/^(.*?)\s+coal mine$/i, 'Mina de carbón de $1'], [/^(.*?)\s+gold mine$/i, 'Mina de oro de $1'], [/^(.*?)\s+copper mine$/i, 'Mina de cobre de $1'], [/^(.*?)\s+diamond mine$/i, 'Mina de diamantes de $1'],
  [/^(.*?)\s+uranium mine$/i, 'Mina de uranio de $1'], [/^(.*?)\s+(?:iron )?mines?$/i, 'Mina de $1'], [/^(.*?)\s+Naval Shipyard$/i, 'Astillero naval de $1'], [/^(.*?)\s+Shipyards?$/i, 'Astillero de $1'],
  [/^(.*?)\s+paper mill$/i, 'Papelera de $1'], [/^(.*?)\s+pulp mill$/i, 'Planta de celulosa de $1'], [/^(.*?)\s+(?:steelworks|steel works|steel plant|steel mill|steel complex)$/i, 'Acería de $1'],
  [/^(.*?)\s+aluminium smelter$/i, 'Fundición de aluminio de $1'], [/^(.*?)\s+chemical (?:plant|factory|complex)$/i, 'Planta química de $1'],
  [/^(.*?)\s+Container Terminals?$/i, 'Terminal de contenedores de $1'], [/^Port of\s+(.*)$/i, 'Puerto de $1'],
];
function enEspanol(nombre, u, v) {
  return String(nombre || '').split(' / ').map(p => {
    for (const [re, m] of TRAD) { const r = p.match(re); if (r) return m.replace('$C', ciudadEs(u, v) || r[1]).replace('$1', r[1]); }
    return p;
  }).join(' / ');
}
for (const a of INFRA.aeropuertos) a.nombre = enEspanol(a.nombre, a.x, a.y);
for (const p of INFRA.puertos) p.nombre = ciudadEs(p.x, p.y, 15) || p.nombre;
for (const n of NUCLEOS) if (n.clase) n.nombre = enEspanol(n.nombre, n.x, n.y);
const AIR = INFRA.aeropuertos, PORT = INFRA.puertos;
Object.assign(LAYER, {
  portMin: pointsLayer(PORT.filter(a => a.rango > 6), 'port', '#14806f', 17, () => S.port && S.zoom >= 4),
  portMaj: pointsLayer(PORT.filter(a => a.rango <= 6), 'port', '#0e9f88', 23, () => S.port && S.zoom >= 1.6),
  airS: pointsLayer(AIR.filter(a => a.cat === 2 && !a.militar), 'air', '#5b6f86', 15, () => S.air && S.zoom >= 7),
  airM: pointsLayer(AIR.filter(a => a.cat === 1 && !a.militar), 'air', '#2f7fd8', 20, () => S.air && S.zoom >= 3),
  airMil: pointsLayer(AIR.filter(a => a.militar), 'air', '#d23b2f', 21, () => S.air && S.zoom >= 2.5),
  airL: pointsLayer(AIR.filter(a => a.cat === 0 && !a.militar), 'air', '#1d5fd1', 26, () => S.air && S.zoom >= 1.4),
});

// ---------- Centrales eléctricas ----------
// Insignia hexagonal (distinta del círculo de aeropuertos y el cuadrado de puertos) con un pictograma por tecnología
const EN_TIPOS = ENER.tipos;
const EN_COL = ['#b04dff', '#5a5f6b', '#ff7a00', '#a8683a', '#0a6cff', '#00b3d9', '#f2b300', '#22a447', '#8e8e93'];
const EN_NOM = ['Central nuclear', 'Central de carbón', 'Central de gas', 'Central de petróleo', 'Central hidroeléctrica', 'Parque eólico', 'Planta solar', 'Central renovable', 'Central eléctrica'];
function enIcon(t) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const hex = r => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i - Math.PI / 2; g.lineTo(64 + r * Math.cos(a), 64 + r * Math.sin(a)); } g.closePath(); };
  g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 9; g.shadowOffsetY = 2;
  g.lineJoin = 'round'; g.fillStyle = '#fff'; hex(61); g.fill(); g.shadowColor = 'transparent';   // borde blanco grueso
  g.fillStyle = EN_COL[t]; hex(51); g.fill();
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round';
  const P = (...pts) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); };
  if (t === 0) { // átomo
    for (const r of [0, 60, 120]) { g.save(); g.translate(64, 64); g.rotate(deg(r)); g.beginPath(); g.lineWidth = 7; g.ellipse(0, 0, 32, 12, 0, 0, 7); g.stroke(); g.restore(); }
    g.beginPath(); g.arc(64, 64, 9, 0, 7); g.fill();
  } else if (t === 1 || t === 3) { // fábrica con chimenea
    P(34, 94, 34, 62, 50, 72, 50, 62, 66, 72, 66, 40, 78, 40, 78, 94); g.closePath(); g.fill();
    g.beginPath(); g.arc(84, 34, 6, 0, 7); g.arc(94, 26, 5, 0, 7); g.fill();
    if (t === 3) { g.fillStyle = EN_COL[t]; g.beginPath(); g.moveTo(52, 78); g.quadraticCurveTo(44, 88, 52, 90); g.quadraticCurveTo(60, 88, 52, 78); g.fill(); }
  } else if (t === 2) { // llama
    g.beginPath(); g.moveTo(64, 26); g.bezierCurveTo(80, 46, 90, 58, 86, 76); g.bezierCurveTo(82, 94, 46, 96, 42, 76);
    g.bezierCurveTo(40, 62, 50, 56, 52, 46); g.bezierCurveTo(58, 54, 60, 58, 60, 64); g.bezierCurveTo(66, 52, 66, 40, 64, 26); g.fill();
  } else if (t === 4) { // presa y olas
    P(36, 40, 92, 40, 84, 60, 44, 60); g.closePath(); g.fill();
    for (const y of [74, 90]) { g.beginPath(); g.moveTo(32, y); g.bezierCurveTo(42, y - 8, 46, y + 8, 56, y); g.bezierCurveTo(66, y - 8, 70, y + 8, 80, y); g.bezierCurveTo(88, y - 6, 92, y + 4, 96, y); g.stroke(); }
  } else if (t === 5) { // aerogenerador
    P(64, 60, 64, 100); g.stroke();
    for (const r of [-90, 30, 150]) { g.save(); g.translate(64, 56); g.rotate(deg(r)); g.beginPath(); g.ellipse(18, 0, 18, 5, 0, 0, 7); g.fill(); g.restore(); }
    g.beginPath(); g.arc(64, 56, 6, 0, 7); g.fill();
  } else if (t === 6) { // sol
    g.beginPath(); g.arc(64, 64, 17, 0, 7); g.fill();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 4 * i; P(64 + 23 * Math.cos(a), 64 + 23 * Math.sin(a), 64 + 33 * Math.cos(a), 64 + 33 * Math.sin(a)); g.stroke(); }
  } else if (t === 7) { // hoja
    g.beginPath(); g.moveTo(38, 90); g.bezierCurveTo(36, 50, 60, 34, 92, 34); g.bezierCurveTo(92, 70, 72, 92, 38, 90); g.fill();
    g.strokeStyle = EN_COL[t]; g.lineWidth = 5; P(42, 86, 76, 52); g.stroke();
  } else { // rayo
    P(70, 26, 42, 70, 62, 70, 56, 102, 86, 54, 66, 54, 76, 26); g.closePath(); g.fill();
  }
  const tx = new THREE.CanvasTexture(c); tx.anisotropy = maxAniso; return tx;
}
const PLANTS = ENER.centrales.map(r => ({ x: r[0], y: r[1], nombre: r[2], tipo: r[3], mw: r[4], pais: r[5], anio: r[6], iso3: r[7] }));
// País soberano de cada central: por su código ISO del WRI y, si no cuadra, por el territorio donde cae
const isoToSob = iso => SOB.has(iso) ? iso : PAISES.find(p => p.iso === iso)?.jug;
for (const c of PLANTS) c.sob = isoToSob(c.iso3) || byId.get(c.pais)?.jug || null;
const EN_SOB = new Map();
for (const c of PLANTS) if (c.sob) {
  const e = EN_SOB.get(c.sob) || EN_SOB.set(c.sob, { mw: 0, n: 0, t: new Array(EN_TIPOS.length).fill(0), nuc: 0 }).get(c.sob);
  e.mw += c.mw; e.n++; e.t[c.tipo] += c.mw; if (c.tipo === 0) e.nuc++;
}
const N_PLANTS = PLANTS.length;   // hasta aquí, las de la fuente (WRI); detrás van las que construye el jugador (S.centrales)
S.enT = S.enT || EN_TIPOS.map(() => true);
const EN_TEX = EN_TIPOS.map((_, t) => enIcon(t)), EN_IMG = [];
const enIco = t => EN_IMG[t] ??= EN_TEX[t].image.toDataURL();   // la misma insignia como imagen, para la tienda y las obras
function capaEnergia(list, t, size, on) { const o = pointsLayer(list, 'energy', null, size, on); o.material.map = EN_TEX[t]; o.material.needsUpdate = true; o.userData.energy = true; o.renderOrder = 7 + (size > 30 ? 2 : size > 24 ? 1 : 0); return o; }
for (let t = 0; t < EN_TIPOS.length; t++) {
  const lay = (list, size, z0) => capaEnergia(list, t, size, () => S.energy && S.enT[t] && S.zoom >= z0 && S.foco !== 'militar');
  const L = PLANTS.filter(c => c.tipo === t);
  LAYER['enL' + t] = lay(L.filter(c => c.mw >= 1000), 34, 1.4);
  LAYER['enM' + t] = lay(L.filter(c => c.mw >= 100 && c.mw < 1000), 27, t === 0 ? 1.4 : 4);
  LAYER['enS' + t] = lay(L.filter(c => c.mw < 100), 21, t === 0 ? 2 : 8);
}

// ---------- Núcleos residenciales e industriales ----------
// Maquetas isométricas según el aspecto real de cada lugar (nucleos.json, de pipeline/nucleos/; iconos de
// pipeline/iconos/nucleos.py). La niebla los oculta como al resto
const NU_NOM = { metropoli: 'Metrópoli', ciudad_blanca: 'Ciudad costera', medina_ocre: 'Medina histórica', medina_roja: 'Medina roja', pueblo_azul: 'Pueblo azul', kasbah: 'Ciudad de adobe', ciudad_interior: 'Ciudad',
  europea: 'Ciudad europea', mediterranea: 'Ciudad mediterránea', nordica: 'Ciudad nórdica', eslava: 'Ciudad eslava', rascacielos: 'Metrópoli', ciudad_americana: 'Ciudad', colonial: 'Ciudad colonial', metropoli_latina: 'Metrópoli tropical', golfo: 'Ciudad del Golfo',
  oriente_medio: 'Ciudad de Oriente Próximo', persa_turca: 'Ciudad de cúpulas y alminares', africana: 'Ciudad africana', metropoli_africana: 'Metrópoli africana', india: 'Ciudad del sur de Asia', china: 'Ciudad de Asia oriental', japonesa: 'Ciudad japonesa',
  sudeste_asiatico: 'Ciudad del Sudeste Asiático', malaya: 'Ciudad malaya', isla_tropical: 'Ciudad insular', oceanica: 'Ciudad de Oceanía', artica: 'Población ártica',
  mina_fosfatos: 'Mina de fosfatos', quimica: 'Industria química', refineria: 'Refinería', automocion: 'Industria del automóvil', aeronautica: 'Industria aeronáutica', siderurgia: 'Siderurgia', mina: 'Mina', pesquera: 'Industria alimentaria', puerto_industrial: 'Puerto industrial', fabrica: 'Fábrica',
  mina_abierta: 'Mina a cielo abierto', petroleo: 'Campo petrolífero', gas: 'Planta o yacimiento de gas', astillero: 'Astillero', electronica: 'Industria electrónica', papelera: 'Papelera' };
// Todos los iconos van en una sola textura (NU_COL × NU_FIL casillas) y cada clase es un único objeto: el tamaño, el zoom
// mínimo y la casilla van por punto, así que miles de núcleos cuestan dos llamadas de dibujo
const NU_TIPOS = [...new Set(NUCLEOS.map(n => n.icono))], NU_COL = 8, NU_FIL = Math.max(1, Math.ceil(NU_TIPOS.length / NU_COL)), NU_PX = LIGERO ? 128 : 256;
const nuAtlas = (() => {
  const c = document.createElement('canvas'); c.width = NU_COL * NU_PX; c.height = NU_FIL * NU_PX;
  const t = new THREE.CanvasTexture(c), g = c.getContext('2d'); t.anisotropy = maxAniso;
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 9; g.shadowOffsetY = 3;
  Promise.all(NU_TIPOS.map((k, i) => new Promise(fin => {
    const img = new Image(); img.onerror = fin;
    img.onload = () => { g.drawImage(img, i % NU_COL * NU_PX + NU_PX / 32, Math.floor(i / NU_COL) * NU_PX + NU_PX / 42, NU_PX * 15 / 16, NU_PX * 15 / 16); fin(); };
    img.src = `iconos/nucleos/${k}.svg?${V}`;
  }))).then(() => { t.needsUpdate = true; dirty = true; });
  return t;
})();
const nuZoom = { value: 1 };
for (const clase of [0, 1]) {
  const L = NUCLEOS.filter(n => n.clase === clase).reverse();   // los más importantes, al final: quedan encima
  const o = pointsLayer(L, 'nucleo', null, 1, () => (clase ? S.ind : S.urb) && S.foco !== 'militar'), at = f => new THREE.BufferAttribute(new Float32Array(L.map(f)), 1);
  o.geometry.setAttribute('tam', at(n => [64, 55, 48][n.rango - 1])); o.geometry.setAttribute('zmin', at(n => n.zoom)); o.geometry.setAttribute('casilla', at(n => NU_TIPOS.indexOf(n.icono)));
  o.material.dispose();
  o.material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,   // sin profundidad: la curvatura del globo los recortaba; la cara oculta se descarta en el sombreador
    uniforms: { niebla: shared.niebla, nieblaOn: shared.nieblaOn, atlas: { value: nuAtlas }, zoom: nuZoom, dpr: { value: renderer.getPixelRatio() } },
    vertexShader: `uniform sampler2D niebla; uniform float nieblaOn, zoom, dpr; attribute float tam, zmin, casilla; varying vec2 vC;${GLSL_NIEBLA}
      void main(){
        vC = vec2(mod(casilla, ${NU_COL}.), floor(casilla / ${NU_COL}.));
        bool ve = zoom >= zmin && dot(normalize(position), cameraPosition) > ${(R * 1.004).toFixed(3)} && luzNiebla(position) >= .5;
        gl_Position = ve ? projectionMatrix * modelViewMatrix * vec4(position, 1.) : vec4(2., 2., 2., 1.);
        gl_PointSize = ve ? tam * dpr : 0.;
      }`,
    fragmentShader: `uniform sampler2D atlas; varying vec2 vC;
      void main(){
        vec4 c = texture2D(atlas, vec2((vC.x + gl_PointCoord.x) / ${NU_COL}., 1. - (vC.y + gl_PointCoord.y) / ${NU_FIL}.));
        if(c.a < .04) discard; gl_FragColor = c;
      }`,
  });
  o.userData.nucleo = true; o.renderOrder = clase ? 5.4 : 5.5; LAYER[clase ? 'nuInd' : 'nuUrb'] = o;
}

// ---------- Rayos ----------
const ray = new THREE.Raycaster(), sphere = new THREE.Sphere(new THREE.Vector3(), R);
function pickUV(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1), camera);
  const p = ray.ray.intersectSphere(sphere, new THREE.Vector3());
  return p ? toUV(p) : null;
}

// ---------- Elección de teselas visibles ----------
function updateTiles() {
  const unitsPerPx = 2 * alt() * Math.tan(deg(FOV / 2)) / innerHeight / renderer.getPixelRatio();
  const need = (2 * Math.PI * R / 8192) / unitsPerPx;
  const L = need > 1.3 ? (need > 2.6 ? (need > 5.2 && TILES.niveles['3'] ? 3 : 2) : 1) : 0;
  const want = new Set();
  if (L > 0) {
    for (const lev of L === 3 ? [2, 3] : L === 2 ? [1, 2] : [1]) {
      const n = TILES.niveles[lev], seen = new Set();
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const uv = pickUV(innerWidth * i / 8, innerHeight * j / 8); if (!uv) continue;
        const tx = Math.floor(uv[0] * n.nx), ty = Math.floor(uv[1] * n.alto / TILES.ts);
        for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) seen.add(`${(tx + a + n.nx) % n.nx}_${Math.max(0, Math.min(n.ny - 1, ty + b))}`);
      }
      for (const k of seen) if (tileSet[lev].has(k)) { want.add(`${lev}/${k}`); if (!cache.has(`${lev}/${k}`)) { const [x, y] = k.split('_').map(Number); tileMesh(lev, x, y); } }
    }
  }
  const now = performance.now();
  for (const [k, e] of cache) { const on = want.has(k); if (e.mesh) e.mesh.visible = on; if (on) e.used = now; }
  evict();
}

// ---------- Etiquetas ----------
const labelsEl = $('labels');
const LAB = PAISES.filter(p => p.etiqueta && (p.jug ? SOB.has(p.jug) : true) && p.km2_tierra > 0)
  .sort((a, b) => a.rango - b.rango || b.km2_tierra - a.km2_tierra).map(p => {
    const el = document.createElement('div'); el.className = 'lb' + (p.rango <= 2 ? ' big' : ''); el.textContent = p.nombre;
    el.style.display = 'none'; labelsEl.appendChild(el);
    return { p, el, w: toXYZ(p.etiqueta[0], p.etiqueta[1], .3) };
  });
// Ciudades: aparecen según su población a medida que acercas (las capitales antes) y ceden el sitio a los países
const CITY = CIU.ciudades.map(([u, v, nombre, pob, cap]) => {
  let minz = pob >= 1e7 ? 1 : pob >= 5e6 ? 1.6 : pob >= 2e6 ? 2.4 : pob >= 1e6 ? 3.4 : pob >= 5e5 ? 5 : pob >= 2e5 ? 7 : pob >= 1e5 ? 10 : 14;
  if (cap) minz = Math.max(1, minz / 1.8);
  return { nombre, cap, minz, u, v, w: toXYZ(u, v, .2), el: null };
});
let cityOn = [];
function cityEl(c) {
  const el = document.createElement('div'); el.className = 'ct' + (c.cap ? ' cap' : ''); el.textContent = c.nombre;
  labelsEl.appendChild(el); return el;
}
function drawCities(placed, W, H, cam) {
  const now = [];
  if (S.cities) for (const c of CITY) {
    if (c.minz > S.zoom || now.length >= 160 || !descubierto(c.u, c.v)) continue;
    if (c.w.x * cam.x + c.w.y * cam.y + c.w.z * cam.z < .25 * R) continue; // cara oculta del globo
    const v = c.w.clone().project(camera), x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
    if (x < -20 || x > W + 20 || y < -10 || y > H + 10) continue;
    const w = c.nombre.length * 6.2 + 12, bx = x + w / 2 - 4; // la caja empieza en el punto y sigue hacia la derecha
    if (placed.some(q => Math.abs(q.x - bx) < q.hw + w / 2 && Math.abs(q.y - y) < 15)) continue;
    placed.push({ x: bx, y, hw: w / 2 });
    c.el ??= cityEl(c); c.el.style.left = x + 'px'; c.el.style.top = y + 'px'; c.el.style.display = '';
    now.push(c);
  }
  for (const c of cityOn) if (!now.includes(c)) c.el.style.display = 'none';
  cityOn = now;
}
function drawLabels() {
  const lim = S.zoom < 1.6 ? 2 : S.zoom < 2.6 ? 3 : S.zoom < 4 ? 4 : S.zoom < 6.5 ? 5 : 10;
  const placed = [], W = innerWidth, H = innerHeight, cam = camera.position.clone().normalize();
  for (const l of LAB) {
    let show = S.labels && (l.p.rango <= lim || l.p.iso === S.sel) && l.w.clone().normalize().dot(cam) > .25;
    if (show) {
      const v = l.w.clone().project(camera), x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
      const hw = l.p.nombre.length * (l.p.rango <= 2 ? 5.8 : 4.8) + 7;
      show = x > -50 && x < W + 50 && y > -20 && y < H + 20 && !placed.some(q => Math.abs(q.x - x) < q.hw + hw && Math.abs(q.y - y) < 24);
      if (show) { placed.push({ x, y, hw }); l.el.style.left = x + 'px'; l.el.style.top = y + 'px'; }
    }
    l.el.style.display = show ? '' : 'none';
  }
  drawCities(placed, W, H, cam);
  drawUnits(W, H, cam);
}

// ---------- Panel de información ----------
const SRC = 'Fuentes: Natural Earth 1:10m y AWS Terrain Tiles, relieve a ~600 m (globo); Banco Mundial (población 2025, PIB); SIPRI (gasto); IISS y Wikipedia (efectivos y material); OurAirports (aeropuertos); WRI Global Power Plant Database 2021 (centrales eléctricas). Industria: Wikidata (CC0); núcleos de Marruecos: © OpenStreetMap contributors (ODbL).';
const MAXG = Math.log10(1e12), MAXA = Math.log10(2.1e6);
function power(n) {
  const g = n.gasto_militar_usd ? Math.log10(n.gasto_militar_usd) / MAXG : 0, a = n.efectivos_activos ? Math.log10(n.efectivos_activos + 1) / MAXA : 0;
  const k = n.cabezas_nucleares ? Math.min(1, Math.log10(n.cabezas_nucleares) / Math.log10(5000)) : 0;
  return Math.max(0, Math.round((g * .45 + a * .35 + k * .2) * 100));
}
const row = (k, v) => v == null || v === '' ? '' : `<dt>${k}</dt><dd>${v}</dd>`;
const num = (k, v, suf = '') => row(k, v == null ? null : fmt(v) + suf);
function enPanel(id) {
  const suyas = (S.jugador && S.centrales || []).filter(c => c.ok && c.pais === id), e0 = EN_SOB.get(id); if (!e0 && !suyas.length && !esMio(id)) return '';
  const e = e0 ? { ...e0, t: [...e0.t] } : { mw: 0, n: 0, t: new Array(EN_TIPOS.length).fill(0), nuc: 0 };
  for (const c of suyas) { e.mw += c.mw; e.n++; e.t[c.t] += c.mw; if (c.t === NUC) e.nuc++; }   // con las que has construido tú
  const ord = e.t.map((mw, t) => [t, mw]).filter(a => a[1] > 0).sort((a, b) => b[1] - a[1]);
  const bar = ord.map(([t, mw]) => `<i style="width:${mw / e.mw * 100}%;background:${EN_COL[t]}" title="${EN_TIPOS[t]}"></i>`).join('');
  return `<h3>Generación eléctrica</h3>
  <div class="mix">${bar}</div>
  <dl>
    ${row('Potencia instalada', fmt(e.mw / 1000, 1) + ' GW')}
    ${num('Centrales registradas', e.n)}
    ${ord.map(([t, mw]) => row(`<span class="dot" style="background:${EN_COL[t]}"></span>${EN_TIPOS[t]}`, fmt(mw / 1000, mw < 1000 ? 2 : 1) + ' GW · ' + fmt(mw / e.mw * 100) + ' %')).join('')}
    ${num('Centrales nucleares', e.nuc || null)}
    ${filasEnergia(id)}
  </dl>${esMio(id) && TJ ? '<button class="sec en-mas" data-energia>Construir una central</button>' : ''}`;
}
// Activos militares. Cada usuario solo conoce los de su propio país; los demás salen clasificados
// (más adelante se podrán obtener negociando o espiando). Los espías son un dato propio del juego.
const espias = n => Math.floor((n.poblacion_con_territorios || n.poblacion || 0) / 1e6);   // 1 por cada millón de habitantes
const M = 'iconos/militar/', MI = 'iconos/misiles/';   // misiles: dibujados por pipeline/iconos/misiles.py   // iconos estilo videojuego, vista cenital con el morro hacia arriba
const ACTIVOS = [
  ['Personal', [
    ['efectivos_activos', 'Efectivos en activo', M + '11_efectivos.svg'],
    ['reservistas', 'Reservistas', M + '12_reservistas.svg'],
    ['paramilitares', 'Paramilitares', M + '13_paramilitares.svg'],
    ['espias', 'Espías', M + '14_espias.svg']]],
  ['Tierra', [
    ['tanques', 'Tanques', M + '15_tanques.svg']]],
  ['Aire', [
    ['aviones_combate', 'Aviones de combate', M + '16_aviones_combate.svg'],
    ['helicopteros_ataque', 'Helicópteros de ataque', M + '21_helicopteros_ataque.svg'],
    ['drones', 'Drones de ataque', 'iconos/unidades/45_dron_combate.svg'],
    ['satelites_militares', 'Satélites militares', M + '22_satelites.svg']]],
  ['Mar', [
    ['portaaviones', 'Portaaviones', M + '23_portaaviones.svg'],
    ['cruceros', 'Cruceros', M + '24_cruceros.svg'],
    ['destructores', 'Destructores', M + '25_destructores.svg'],
    ['fragatas', 'Fragatas', M + '26_fragatas.svg'],
    ['corbetas', 'Corbetas', M + '31_corbetas.svg'],
    ['buques_anfibios', 'Buques anfibios', M + '32_buques_anfibios.svg'],
    ['submarinos_nucleares', 'Submarinos nucleares', M + '33_submarinos_nucleares.svg'],
    ['submarinos_convencionales', 'Submarinos convencionales', M + '34_submarinos_convencionales.svg']]],
  ['Misiles', [
    ['srbm', 'Misiles de corto alcance', MI + 'srbm.svg'],
    ['srbm_racimo', 'Misiles de corto alcance con submuniciones', MI + 'srbm_racimo.svg'],
    ['antisubmarinos', 'Misiles antisubmarinos', MI + 'antisubmarinos.svg'],
    ['mrbm', 'Misiles de medio alcance', MI + 'mrbm.svg'],
    ['irbm', 'Misiles de largo alcance', MI + 'irbm.svg'],
    ['nuclear_tactico', 'Misiles nucleares tácticos (10 kt)', MI + 'nuclear_tactico.svg'],
    ['nuclear_medio', 'Misiles nucleares de medio alcance (150 kt)', MI + 'nuclear_medio.svg'],
    ['cabezas_nucleares', 'Misiles nucleares intercontinentales (300 kt)', MI + 'cabezas_nucleares.svg'],
    ['termonuclear', 'Misiles termonucleares (1 Mt)', MI + 'termonuclear.svg']]],
  ['Defensa antiaérea', [
    ['baterias_antiaereas', 'Baterías de misiles antiaéreos', MI + 'baterias_antiaereas.svg']]],
];
const activo = (n, k) => k === 'espias' ? espias(n) : (n[k] || 0) + (k === 'satelites_militares' && esMio(n.id) ? S.sats?.length || 0 : 0);
const esMio = id => !!S.jugador && S.jugador.pais === id;
const CANDADO = '<svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><rect x=".8" y="5.5" width="9.4" height="6.8" rx="1.6" fill="currentColor"/><path d="M2.8 5.6V4a2.7 2.7 0 0 1 5.4 0v1.6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
// Lo que tienes de verdad: unidades vivas de tu ejército por tipo, y con cuántas empezaste (para marcar pérdidas y ganancias)
function cuentas() {
  const E = S.jugador && S.ejercito?.pais === S.jugador.pais ? S.ejercito : null; if (!E) return null;
  const hoy = {}; for (const g of E.g) if (g.n > 0) hoy[g.k] = (hoy[g.k] || 0) + g.n;
  if (!E.ini) { E.ini = {}; for (const g of E.g) E.ini[g.k] = (E.ini[g.k] || 0) + (g.nMax ?? g.n); }
  return { hoy, ini: E.ini };
}
function militarPanel(n) {
  if (esMio(n.id)) {
    const pw = power(n), C = cuentas();
    // Cifra viva (si el tipo está desplegado en el mapa) con la diferencia respecto al inicio: −7 perdidos, +40 conquistados
    const vivo = (...ks) => {
      const desp = ks.filter(k => DOM_DE[k]);
      if (!C || !desp.length) return ks.reduce((s, k) => s + (activo(n, k) || 0), 0) || null;
      const v = desp.reduce((s, k) => s + (C.hoy[k] || 0), 0), d = v - desp.reduce((s, k) => s + (C.ini[k] || 0), 0);
      return { v, d };
    };
    const cif = (k, x) => x == null ? '' : typeof x === 'number' ? num(k, x)
      : !x.v && !x.d ? '' : row(k, `${x.d ? `<span class="dif ${x.d < 0 ? 'menos' : 'mas'}">${x.d > 0 ? '+' : '−'}${fmt(Math.abs(x.d))}</span> ` : ''}${fmt(x.v)}`);
    return `<h3>Capacidad militar · tu país</h3>
  <dl>
    ${row('Presupuesto de defensa ' + (TJ ? anioDe(ahora()) : n.gasto_militar_anio || ''), n.gasto_militar_usd ? musd(presupuesto(n.id)) + ' <span class="dif mas">+1 %/año</span>' : 'sin dato')}
    ${row('· de las centrales eléctricas', musd(aporteCentrales(n.id)))}
    ${ingresoVentas() ? row('· de la venta de energía', musd(ingresoVentas())) : ''}
    ${row('· de países conquistados', aporteConquistas(n.id) ? musd(aporteConquistas(n.id)) : null)}
    ${row('Fondos para compras', S.fondos != null ? musd(S.fondos) : null)}
    ${row('Gasto en % del PIB', n.gasto_militar_pct_pib != null ? fmt(n.gasto_militar_pct_pib, 1) + ' %' : null)}
    ${cif('Efectivos en activo', vivo('efectivos_activos'))}
    ${cif('Reservistas', vivo('reservistas'))}
    ${cif('Paramilitares', vivo('paramilitares'))}
    ${cif('Espías', vivo('espias'))}
    ${cif('Tanques', vivo('tanques'))}
    ${cif('Aviones de combate', vivo('aviones_combate'))}
    ${cif('Helicópteros de ataque', vivo('helicopteros_ataque'))}
    ${cif('Drones de ataque', vivo('drones'))}
    ${cif('Portaaviones', vivo('portaaviones'))}
    ${cif('Buques de combate', vivo('cruceros', 'destructores', 'fragatas', 'corbetas'))}
    ${cif('Buques anfibios', vivo('buques_anfibios'))}
    ${cif('Submarinos', vivo('submarinos_nucleares', 'submarinos_convencionales'))}
    ${cif('Misiles nucleares', vivo('nuclear_tactico', 'nuclear_medio', 'cabezas_nucleares', 'termonuclear'))}
    ${cif('Misiles convencionales', vivo('srbm', 'srbm_racimo', 'antisubmarinos', 'mrbm', 'irbm'))}
    ${cif('Baterías antiaéreas', vivo('baterias_antiaereas'))}
    ${num('Satélites militares', activo(n, 'satelites_militares') || null)}
    ${row('Índice de poder provisional', pw + '/100')}
  </dl>
  <div class="meter"><i style="width:${pw}%"></i></div>`;
  }
  // Clasificado: las barras tachadas tienen anchos fijos para no delatar el tamaño real de las cifras
  const filas = ['Gasto en defensa', 'Efectivos en activo', 'Tanques', 'Aviones de combate', 'Buques de combate', 'Submarinos', 'Cabezas nucleares'];
  const yo = S.jugador && SOB.get(S.jugador.pais);
  return `<h3>Capacidad militar <span class="clasif-tag">${CANDADO} Clasificado</span></h3>
  <dl class="clasif">${filas.map((f, i) => `<dt>${f}</dt><dd><i class="tachado" style="width:${[58, 46, 34, 40, 28, 22, 36][i]}px"></i></dd>`).join('')}</dl>
  <p class="note">Solo conoces las cifras militares de tu propio país. Podrás obtener estas negociando o espiando.</p>
  <div class="acc">
    <button class="sec" data-hablar="${n.id}">Negociar</button>
    <button class="sec" disabled title="Próximamente">Espiar${yo ? ` · ${fmt(espias(yo))} espías` : ''}</button>
  </div>`;
}
// Soberanía: la tuya, la de los países en guerra contigo y quién ha conquistado a quién
// Objetivos: victoria militar (conquistas) o diplomática (aliados a la vez). Se ven en la ficha de tu país
const OBJ = COMB.objetivos;
const progresoObj = () => { const yo = S.jugador?.pais; return { conq: Object.keys(S.conquistas || {}).filter(p => duenoDe(p) === yo).length, ali: Object.keys(S.diplo || {}).filter(p => S.diplo[p].estado === 'alianza' && !S.guerra?.[p] && !S.conquistas?.[p]).length }; };
function objetivosPanel() {
  const o = progresoObj(), barra = (v, m) => `<div class="meter"><i style="width:${Math.min(100, v / m * 100)}%"></i></div>`;
  return `<h3>Objetivos</h3><dl class="obj"><dt>Victoria militar: conquista ${OBJ.conquistas} países</dt><dd>${o.conq} / ${OBJ.conquistas}</dd><dd class="b">${barra(o.conq, OBJ.conquistas)}</dd>
    <dt>Victoria diplomática: ${OBJ.alianzas} aliados a la vez</dt><dd>${o.ali} / ${OBJ.alianzas}</dd><dd class="b">${barra(o.ali, OBJ.alianzas)}</dd></dl>`;
}
function vigilaObjetivos() {
  if (!S.jugador || S.victoria || S.derrota) return; const o = progresoObj(), tipo = o.conq >= OBJ.conquistas ? 'militar' : o.ali >= OBJ.alianzas ? 'diplomática' : null; if (!tipo) return;
  S.victoria = tipo; sfx('entrega', { tipo: 'victoria', txt: `¡Victoria ${tipo}!` });
  const el = $('rendicion'), yo = S.jugador.pais;
  el.innerHTML = `${CERRAR}<div class="rd-cab"><span class="rd-fl">${bandera(yo)}</span><div><b>¡Victoria ${tipo}!</b><span>${esc(SOB.get(yo).nombre)} · comandante ${esc(S.jugador.nombre)}</span></div></div>
    <p>${tipo === 'militar' ? `Has conquistado ${o.conq} países.` : `Tienes ${o.ali} aliados a la vez.`} Puedes seguir jugando o empezar otra partida.</p>
    <div class="acc"><button class="sec" data-luego>Seguir jugando</button><button class="pri" data-nueva>Nueva partida</button></div>`;
  el.hidden = false; aviso(`¡Victoria ${tipo}!`, 'bueno');
}
function soberaniaPanel(n) {
  const yo = S.jugador?.pais, por = S.conquistas?.[n.id];
  if (por) return `<h3>Soberanía</h3><p class="note">${bandera(por)} Conquistado por ${esc(SOB.get(por)?.nombre || '')}.</p>`;
  if (!yo) return '';
  const sb = soberania(n.id), pc = sb * 100, G = S.guerra?.[n.id];
  return `<h3>Soberanía${n.id === yo ? ' · tu país' : ''}</h3>
  <div class="sobe"><div class="meter"><i style="width:${pc}%"></i><s style="left:${RINDE * 100}%"></s></div><b>${fmt(Math.floor(pc))} %</b></div>
  <p class="note">${n.id === yo ? 'Si te destruyen más del 85 % de tus puntos de vida (fuerzas e instalaciones), tu país se rinde.'
    : G?.rendido ? `${esc(n.nombre)} se ha rendido.` : G ? `En guerra contigo. Se rinde cuando le hayas destruido más del 85 % de sus puntos de vida (fuerzas e instalaciones).`
    : 'En paz contigo. Un país se rinde cuando le destruyen más del 85 % de sus puntos de vida (fuerzas e instalaciones).'}</p>
  ${G?.rendido ? `<div class="acc"><button class="pri" data-conquistar="${n.id}">Conquistar ${esc(n.nombre)}</button></div>` : ''}`;
}
// Satélite espía: botón para lanzarlo (o redirigir uno que ya está en órbita) y estado del que sobrevuela este país
function satelitePanel(n) {
  if (!S.jugador || esMio(n.id) || S.conquistas?.[n.id]) return '';
  const s = satDe(n.id), libres = (S.sats || []).filter(x => x.activo && x.pais !== n.id);
  let h;
  if (s?.activo) h = `<p class="note">Un satélite tuyo sobrevuela ${esc(n.nombre)}: ves sus instalaciones y sus tropas en directo (qué hay y dónde, no cuántas).</p>
    <div class="acc"><button class="pri" data-satver="${n.id}">Ver en el mapa</button></div>`;
  else if (s) h = `<p class="note">Satélite en camino: llega en ${dur(Math.max(0, s.llega - ahora()) / 36e5)}.</p>`;
  else h = `<p class="note">Con un satélite encima verás todas sus instalaciones y tropas. Tarda ${dur(SAT.lanzamiento_h)} en llegar.</p>
    <div class="acc"><button class="pri" data-satlanza="${n.id}">Lanzar satélite · ${musd(SAT.precio_musd * 1e6)}</button></div>
    ${libres.length ? `<div class="acc">${libres.map(x => `<button class="sec" data-satmueve="${x.id}">Traer el de ${esc(SOB.get(x.pais)?.nombre || '')} · ${durJ(SAT.redirigir_h)}</button>`).join('')}</div>` : ''}`;
  return `<h3>Satélite</h3>${h}`;
}
// Botón de cierre del panel: se queda arriba aunque el panel tenga scroll
const CERRAR = '<button class="cerrar" aria-label="Cerrar panel" title="Cerrar (Esc)"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>';
// Cerrar el panel deselecciona el país; vuelve a abrirse al elegir otro
function cerrarInfo() { S.infoOff = true; $('info').hidden = true; if (S.sel) select(0); }
$('info').addEventListener('click', e => { if (e.target.closest('.cerrar')) cerrarInfo(); const c = e.target.closest('[data-conquistar]'); if (c) conquistar(c.dataset.conquistar); const h = e.target.closest('[data-hablar]'); if (h) abreDiplo(h.dataset.hablar);
  const nb = e.target.closest('[data-nuevabase]'), vb = e.target.closest('[data-verbase]'); if (nb) return empiezaBase(nb.dataset.nuevabase);
  if (e.target.closest('[data-energia]')) return abreTienda(null, true);
  if (vb) { const b = S.bases.find(b => b.id === vb.dataset.verbase), [lo, la] = uvToLonLat(b.u, b.v); animateTo({ lon: lo, lat: la, zoom: Math.max(8, S.zoom) }); return abrirInst(b.id, innerWidth / 2, innerHeight / 2); }
  const s = e.target.closest('[data-satlanza],[data-satmueve],[data-satver]')?.dataset; if (!s) return;
  if (s.satlanza) lanzarSatelite(s.satlanza); else if (s.satmueve) moverSatelite(+s.satmueve, S.sel); else verDesdeSatelite(s.satver); });
function select(iso, focus) {
  S.sel = SOB.has(iso) ? iso : 0; shared.sel.value = GIDX.get(S.sel) || 0; dirty = true;
  const n = SOB.get(S.sel);
  if (n) S.infoOff = false;
  $('info').hidden = !!S.infoOff;
  if (!n) { $('info').innerHTML = `${CERRAR}<h2>Elige un país</h2><div class="sub">Pulsa el nombre de un país en el globo o búscalo arriba. Arrastra para girarlo y ${MOVIL.matches ? 'pellizca' : 'usa la rueda'} para acercar.</div><p class="note">${SRC}</p>`; partidaSync(); snap(); return; }
  const terr = PAISES.filter(p => p.jug === n.id && p.iso !== n.id).map(p => p.nombre);
  $('info').innerHTML = `${CERRAR}<h2>${esc(n.nombre)}</h2>
  <div class="sub">Capital: ${esc(n.capital)}${terr.length ? ' · con ' + esc(terr.slice(0, 6).join(', ')) + (terr.length > 6 ? ` y ${terr.length - 6} más` : '') : ''}</div>
  ${soberaniaPanel(n)}
  ${esMio(n.id) ? objetivosPanel() : ''}
  ${satelitePanel(n)}
  ${basesPanel(n)}
  <dl>
    ${num('Población ' + (n.poblacion_anio || ''), n.poblacion_con_territorios || n.poblacion)}
    ${row('PIB ' + (n.pib_anio || ''), n.pib_usd ? fmt(n.pib_usd / 1e9, 0) + ' mil M$' : null)}
    ${num('Territorio', n.area_tierra_km2_oficial || n.area_tierra_km2_geom, ' km²')}
    ${num('Mar territorial (12 mn)', n.mar_territorial_km2, ' km²')}
    ${num('Zona económica (200 mn)', n.zee_km2_aprox, ' km²')}
    ${num('Espacio aéreo', n.espacio_aereo_km2, ' km²')}
  </dl>
  ${militarPanel(n)}
  ${enPanel(n.id)}
  <p class="note">Espacio aéreo (borde azul) = territorio + mar territorial. Zonas marítimas aproximadas.${esMio(n.id) ? ' Material militar indicativo (mezcla años 2020-2025); espías: 1 por cada millón de habitantes.' : ''}</p>`;
  const f = mainFeat(n.id);
  if (focus && f?.caja) focusBox(f.caja);
  partidaSync(); snap();
}

// ---------- Interacción ----------
const ptrs = new Map(); let moved = 0, pinch0 = null, rastro = [], gLon = 0, gLat = 0;
// ⇧ + arrastrar con el ratón: recuadro de selección (no gira el globo). Selecciona los grupos cuyos iconos quedan dentro
let caja0 = null;
function cajaFin(e) {
  const r = $('recuadro'); r.hidden = true; const a = caja0; caja0 = null; if (!a) return;
  const x0 = Math.min(a.x, e.clientX), x1 = Math.max(a.x, e.clientX), y0 = Math.min(a.y, e.clientY), y1 = Math.max(a.y, e.clientY);
  if (x1 - x0 < 6 && y1 - y0 < 6) { const u = unidadEn(e.clientX, e.clientY); if (u) seleccionar(u, true); return; }
  const ids = new Set(); for (const el of pool) if (el.style.display !== 'none' && el._pila) { const x = parseFloat(el.style.left), y = parseFloat(el.style.top); if (x >= x0 && x <= x1 && y >= y0 && y <= y1) el._pila.det.forEach(d => ids.add(d.id)); }
  for (const el of pool) if (el.style.display !== 'none' && el._info) { const x = parseFloat(el.style.left), y = parseFloat(el.style.top); if (x >= x0 && x <= x1 && y >= y0 && y <= y1) el._info.det.forEach(d => ids.add(d.id)); }
  if (!ids.size) return;
  for (const i of ids) SEL.add(i); CANT = 0; apuntar(false); pintaOrdenes(); dirty = true; sonidoSel();
}
// Mantener pulsado (pantalla táctil): sobre un grupo, lo añade o quita de la selección; sobre el mapa, con unidades
// seleccionadas, las mueve allí (como el clic derecho); sin selección, cuenta qué hay en ese punto
let largo = null, largoHecho = false;
function pulsacionLarga(x, y) {
  largoHecho = true; vibra(20);
  const u = unidadEn(x, y), en = enemigoEncima(x, y, u, false); if (en) { SEL.size ? atacaEnemigo(en, x, y) : abrirEnemigo(en, x, y); return; }
  if (u) { seleccionar(u, true); return; }
  if (SEL.size) { const uv = pickUV(x, y); if (apuntando === 'atacar') atacaPunto(x, y); else if (uv) { apuntando = 'mover'; ordenar('objetivo', toXYZ(...uv).normalize()); } return; }
  infoToque(x, y);
}
function infoToque(x, y) {   // sin ratón no hay «hover»: la descripción sale al tocar, unos segundos
  const t = describe(x, y); if (!t) return;
  tip.textContent = t; tip.style.display = 'block'; tip.style.left = Math.max(8, Math.min(innerWidth - 268, x - 120)) + 'px'; tip.style.top = Math.max(8, y - 64) + 'px';
  clearTimeout(infoToque.t); infoToque.t = setTimeout(() => { tip.style.display = 'none'; }, 3200);
}
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  clearTimeout(largo); largoHecho = false;
  if (e.pointerType === 'touch' && S.jugador) { const x = e.clientX, y = e.clientY; largo = setTimeout(() => { if (ptrs.size <= 1 && moved < 10) pulsacionLarga(x, y); }, 550); }   // el botón derecho marca destinos (menú contextual), no gira el globo
  if (e.shiftKey && e.pointerType === 'mouse' && S.jugador && !apuntando) { try { canvas.setPointerCapture(e.pointerId); } catch {} caja0 = { x: e.clientX, y: e.clientY }; return; }
  try { canvas.setPointerCapture(e.pointerId); } catch {}   // algunos navegadores lo rechazan: no debe romper el clic
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; parar(); cerrarFicha(); cerrarInst(); canvas.style.cursor = '';
  rastro = []; // muestras recientes del arrastre para calcular la velocidad al soltar
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.zoom }; }
  canvas.classList.add('drag');
});
canvas.addEventListener('pointermove', e => {
  if (caja0) { const r = $('recuadro'); r.hidden = false; Object.assign(r.style, { left: Math.min(caja0.x, e.clientX) + 'px', top: Math.min(caja0.y, e.clientY) + 'px', width: Math.abs(e.clientX - caja0.x) + 'px', height: Math.abs(e.clientY - caja0.y) + 'px' }); return; }
  const p = ptrs.get(e.pointerId);
  if (!p) { hover(e); return; }
  if (ptrs.size === 2 && pinch0) {
    p.x = e.clientX; p.y = e.clientY; const [a, b] = [...ptrs.values()];
    S.zoom = pinch0.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d; moved = 99; applyCam(); return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (moved >= 10 || ptrs.size > 1) clearTimeout(largo);
  const degPx = THREE.MathUtils.radToDeg(2 * alt() * Math.tan(deg(FOV / 2)) / innerHeight / R);
  const dLon = -dx * degPx / Math.max(.2, Math.cos(deg(S.lat))), dLat = dy * degPx;
  S.lon += dLon; S.lat += dLat;
  gLon += dLon; gLat += dLat; const t = performance.now();
  rastro.push({ t, lon: gLon, lat: gLat }); while (rastro.length > 2 && t - rastro[0].t > 100) rastro.shift();
  p.x = e.clientX; p.y = e.clientY; applyCam();
});
function soltar() { // velocidad media de los últimos ~100 ms; si te habías parado antes de soltar, no hay inercia
  const a = rastro[0], b = rastro[rastro.length - 1], now = performance.now(); rastro = [];
  if (!SUAVE || !a || b.t - a.t < 8 || now - b.t > 60) return;
  const v = Math.hypot(b.lon - a.lon, b.lat - a.lat) / (b.t - a.t), k = Math.min(1, VMAX / S.zoom / v); // tope de velocidad, en proporción al zoom
  INER.vlon = (b.lon - a.lon) / (b.t - a.t) * k; INER.vlat = (b.lat - a.lat) / (b.t - a.t) * k;
}
const up = e => {
  if (caja0) { cajaFin(e); return; }
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; canvas.classList.remove('drag');
  if (ptrs.size === 1) rastro = []; // tras un pellizco, el dedo que queda no lanza inercia
  clearTimeout(largo);
  if (e.type === 'pointerup' && ptrs.size === 0) { if (largoHecho) { largoHecho = false; return; } moved < 6 ? click(e) : soltar(); }
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
// En táctil, tras levantar el dedo el navegador manda además un «clic» de ratón en ese punto: si el toque acaba de abrir un
// panel ahí, pulsaría un botón sin querer. El mapa solo usa los eventos de puntero, así que se anula (y se cierra el teclado)
canvas.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); if (document.activeElement?.matches('input,textarea,select')) document.activeElement.blur(); }, { passive: false });
// Clic izquierdo selecciona unidades; clic derecho manda lo seleccionado a ese punto (si estabas en «Atacar», lo ataca).
// En Mac, ctrl+clic también abre el menú contextual pero llega como botón 0: ahí sigue siendo añadir a la selección.
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (e.button !== 2 || !SEL.size) return;
  const en = enemigoEn(e.clientX, e.clientY); if (en) { atacaEnemigo(en, e.clientX, e.clientY); return; }   // clic derecho sobre un enemigo: atacarlo
  const uv = pickUV(e.clientX, e.clientY); if (!uv) return;
  if (apuntando === 'atacar') return atacaPunto(e.clientX, e.clientY);
  apuntando = 'mover'; ordenar('objetivo', toXYZ(...uv).normalize());
});
// Cambia el zoom manteniendo fijo el punto del globo bajo (x, y)
function zoomHacia(z, x, y) {
  const before = pickUV(x, y);
  S.zoom = z; applyCam();
  const after = pickUV(x, y);
  if (before && after) {
    const [a0, b0] = uvToLonLat(...before), [a1, b1] = uvToLonLat(...after);
    let dl = a0 - a1; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
    S.lon += dl; S.lat += b0 - b1; applyCam();
  }
}
canvas.addEventListener('wheel', e => {
  e.preventDefault(); anim = null; INER.vlon = INER.vlat = 0; cerrarFicha();
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  const z0 = INER.zt ?? Math.log(S.zoom), z1 = Math.max(0, Math.min(Math.log(ZMAX), z0 - dy * .0015));
  if (!SUAVE) return zoomHacia(Math.exp(z1), e.clientX, e.clientY);
  INER.zt = z1; INER.zx = e.clientX; INER.zy = e.clientY; // el cuadro a cuadro lo acerca suavemente hacia el cursor
}, { passive: false });
// Un paso de inercia por fotograma (lo llama el bucle de render)
function inercia(now) {
  const dt = Math.min(50, now - (INER.t || now)); INER.t = now;
  if (!dt) return;
  if (INER.zt != null) {
    const lz = Math.log(S.zoom), nz = lz + (INER.zt - lz) * (1 - Math.exp(-dt / T_ZOOM));
    const fin = Math.abs(INER.zt - nz) < .002;
    zoomHacia(Math.exp(fin ? INER.zt : nz), INER.zx, INER.zy);
    if (fin) INER.zt = null;
  }
  if (INER.vlon || INER.vlat) {
    S.lon += INER.vlon * dt; S.lat += INER.vlat * dt;
    if (Math.abs(S.lat) >= 85) INER.vlat = 0;
    const f = Math.exp(-dt / T_GIRO); INER.vlon *= f; INER.vlat *= f;
    if (Math.hypot(INER.vlon, INER.vlat) * S.zoom < 1e-3) INER.vlon = INER.vlat = 0; // casi parado: fin
    applyCam();
  }
}

const tip = $('tip');
function infraAt(cx, cy) {
  let best = null, bd = 16; const cam = camera.position.clone().normalize();
  // los núcleos (más grandes y pintados debajo) solo cuentan si no hay otra instalación bajo el puntero
  for (const nu of [false, true]) if (!nu || !best) for (const o of Object.values(LAYER)) if (o.isPoints && o.visible && !!o.userData.nucleo === nu) {
    if (nu && bd === 16) bd = 24;
    const a = o.geometry.attributes.position.array;
    for (let i = 0; i < o.userData.list.length; i++) {
      if (nu && o.userData.list[i].zoom > S.zoom) continue;
      if (!descubierto(o.userData.list[i].x, o.userData.list[i].y)) continue;
      const w = new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
      if (w.clone().normalize().dot(cam) < .1) continue;
      const v = w.project(camera), d = Math.hypot((v.x + 1) / 2 * innerWidth - cx, (1 - v.y) / 2 * innerHeight - cy);
      if (d < bd) { bd = d; best = { it: o.userData.list[i], port: o.userData.port, energy: o.userData.energy }; }
    }
  }
  return best;
}
function describe(cx, cy) {
  const en = apuntando !== 'mover' && apuntando !== 'construir' && (apuntando ? enemigoEn(cx, cy) : enemigoEncima(cx, cy, unidadEn(cx, cy)));
  if (en) {
    const n = SOB.get(en.pais)?.nombre || 'otro país', pulsa = TACTIL ? 'toca' : 'pulsa';
    if (en.tipos) return `${fuerzasDe(en)}: ${en.tipos.map(([k]) => minus(ICO[k].nom)).filter((x, i, L) => L.indexOf(x) === i).join(', ')} · ${pulsa} para elegir un blanco`;
    return `${ICO[en.k].nom} de ${n} · cifra desconocida (hará falta espiar) · ${pulsa} para ${SEL.size ? 'atacar a esta unidad' : 'ver quién puede atacarla'}`;
  }
  const le = !apuntando && !unidadEn(cx, cy) && etiquetaEn(cx, cy);
  if (le) return `${SOB.get(le.p.jug).nombre} · pulsa para ver sus datos`;
  if (apuntando === 'atacar') { const o = objetivoEn(cx, cy), m = sel().find(g => ES_MISIL(g.k)); return o ? (m ? `Lanzar sobre ${fmt(angKm(V3(m.pos), o.p))} km: ` : 'Atacar: ') + (o.nom || nombreLugar(o.p)) : ''; }
  if (apuntando || (SEL.size && !unidadEn(cx, cy))) { const uv = pickUV(cx, cy); return uv ? (apuntando === 'construir' ? `Construir ${CONSTR?.central != null ? minus(EN_NOM[CEN.tipos[CONSTR.central].tipo]) : 'base'} en ` : apuntando ? 'Mover a: ' : 'Clic derecho: mover a ') + nombreLugar(toXYZ(...uv).normalize()) : ''; }
  const bm = baseEn(cx, cy); if (bm) { const c = miCentral(bm); return c ? `${EN_NOM[c.t]}: ${c.nombre} · en obras, lista en ${dur(Math.max(0, c.lista - ahora()) / 36e5)}` : `${S.bases.find(b => b.id === bm).nombre} · pulsa para ver sus unidades`; }
  const ue = unidadEn(cx, cy);
  if (ue?._pila) return `${[...cuenta(ue._pila.det)].map(([k, c]) => `${fmt(c)} ${nomU(k, c).toLowerCase()}`).join(', ')} · ${TACTIL ? 'toca para seleccionarlos' : 'pulsa para seleccionarlos (⇧ para añadir)'}`;
  if (ue) { const u = ue._info; return (u.uno ? `${SING[u.k]} · ${u.uno} de ${u.total}` : `${ICO[u.k].nom} · grupo de ${fmt(u.total)}`) + ' · pulsa para dar órdenes (⇧ para añadir)'; }
  const inf = infraAt(cx, cy);
  if (inf) {
    const it = inf.it, pais = byId.get(it.pais)?.nombre, r = S.danos?.[ID_DE.get(it)];
    if (it.nucleo && !r) return `${NU_NOM[it.icono]}: ${it.nombre} · ${it.detalle}`;
    if (r) return `${r.tipo} ${r.nombre} · ${r.hp <= 0 ? 'destruida' : fmt(salud(r.hp, r.max)) + ' % de vida'} · pulsa para ver su estado`;
    if (inf.energy) return `${EN_NOM[it.tipo]}: ${it.nombre} · ${fmt(it.mw)} MW${it.anio ? ' · desde ' + it.anio : ''}${SOB.get(it.sob) ? ' · ' + SOB.get(it.sob).nombre : ''}`;
    if (inf.port) return `Puerto de ${it.nombre}${pais ? ' · ' + pais : ''}`;
    const tipo = it.militar ? 'Base aérea militar' : ['Aeropuerto internacional', 'Aeropuerto', 'Aeródromo'][it.cat];
    return `${tipo}: ${it.nombre}${it.iata ? ' (' + it.iata + ')' : it.icao ? ' (' + it.icao + ')' : ''}${it.ciudad ? ' · ' + it.ciudad : ''}${pais ? ' · ' + pais : ''}`;
  }
  const uv = pickUV(cx, cy); if (!uv) return '';
  const { o, z } = idAt(...uv), p = byId.get(o);
  if (!p) return z === 0 ? 'Aguas internacionales' : '';
  if (!descubierto(...uv)) return 'Territorio sin explorar';
  const sob = SOB.get(p.jug), nm = sob && sob.id !== p.iso ? `${p.nombre} (${sob.nombre})` : p.nombre;
  return z === 3 ? nm : z === 1 ? `Mar territorial de ${sob?.nombre || p.nombre}` : `Zona económica de ${sob?.nombre || p.nombre}`;
}
// Los países se seleccionan solo pulsando su nombre. Las etiquetas no captan eventos (para no estorbar al
// arrastre del globo): se busca la etiqueta visible bajo el puntero
function etiquetaEn(cx, cy) {
  for (const l of LAB) {
    if (l.el.style.display === 'none') continue;
    const r = l.el.getBoundingClientRect();
    if (cx >= r.left - 4 && cx <= r.right + 4 && cy >= r.top - 3 && cy <= r.bottom + 3) return SOB.has(l.p.jug) ? l : null;
  }
  return null;
}
let hoverT = 0, labHov = null;
function hover(e) {
  const now = performance.now(); if (now - hoverT < 50) return; hoverT = now;
  const x = e.clientX, y = e.clientY, u = unidadEn(x, y), lab = u ? null : etiquetaEn(x, y);
  if (lab !== labHov) { labHov?.el.classList.remove('hov'); lab?.el.classList.add('hov'); labHov = lab; }
  shared.hov.value = lab ? groupOf(lab.p.id) : 0;   // resalta el país solo al pasar por su nombre
  // el dedo, sobre todo lo que se puede pulsar; apuntando, manda la cruz
  canvas.style.cursor = !apuntando && (u || lab || enemigoEn(x, y) || baseEn(x, y) || instalacionEn(x, y)) ? 'pointer' : '';
  const t = describe(e.clientX, e.clientY);
  tip.style.display = t ? 'block' : 'none'; tip.textContent = t;
  tip.style.left = Math.min(innerWidth - 260, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
}
function click(e) {
  if (apuntando === 'construir') { const uv = pickUV(e.clientX, e.clientY); if (uv) construir(toXYZ(...uv).normalize()); return; }
  if (apuntando === 'atacar') { const en = enemigoEn(e.clientX, e.clientY); return en ? atacaEnemigo(en, e.clientX, e.clientY) : atacaPunto(e.clientX, e.clientY); }   // apuntando a una unidad: a por ella; si no, al punto
  if (apuntando) { const uv = pickUV(e.clientX, e.clientY); if (uv) ordenar('objetivo', toXYZ(...uv).normalize()); return; }
  // Un enemigo: con unidades seleccionadas, atacarlo; sin ellas, su ficha con las que pueden hacerlo
  const u = unidadEn(e.clientX, e.clientY), en = !e.shiftKey && enemigoEncima(e.clientX, e.clientY, u);
  if (en) return SEL.size ? atacaEnemigo(en, e.clientX, e.clientY) : abrirEnemigo(en, e.clientX, e.clientY);
  if (u) return seleccionar(u, e.shiftKey || e.metaKey || e.ctrlKey);
  const bm = baseEn(e.clientX, e.clientY); if (bm) return abrirInst(bm, e.clientX, e.clientY);
  const l = etiquetaEn(e.clientX, e.clientY);
  if (l) return select(l.p.jug, false);
  const ins = instalacionEn(e.clientX, e.clientY);
  if (ins) return abrirInst(ins, e.clientX, e.clientY);
  cerrarInst();
  if (e.pointerType === 'touch') infoToque(e.clientX, e.clientY);

}

// Controles
const setView = v => { S.view = v; shared.mode.value = v === 'pol' ? 0 : 1; $('vPol').setAttribute('aria-pressed', v === 'pol'); $('vRel').setAttribute('aria-pressed', v === 'rel'); pintaVista(); applyCam(); };
// Móvil: un solo botón con el icono y el nombre de la vista actual; al pulsarlo pasa a la otra
function pintaVista() {
  const pol = S.view === 'pol', b = $('vistaBtn');
  for (const i of b.querySelectorAll('[data-vista]')) i.style.display = i.dataset.vista === S.view ? '' : 'none';
  $('vistaTxt').textContent = pol ? 'Política' : 'Relieve';
  b.setAttribute('aria-label', pol ? 'Vista política: cambiar a relieve' : 'Vista de relieve: cambiar a política');
}
$('vPol').onclick = () => setView('pol'); $('vRel').onclick = () => setView('rel');
function pintaFoco() { for (const b of document.querySelectorAll('[data-foco]')) b.setAttribute('aria-pressed', (S.foco || 'todo') === b.dataset.foco); }
document.addEventListener('click', e => { const b = e.target.closest('[data-foco]'); if (b) { S.foco = b.dataset.foco; pintaFoco(); applyCam(); dirty = true; snap(); } const s = e.target.closest('#cSon'); if (s) { S.sonido = s.checked; snap(); } });
document.addEventListener('click', e => { if (!e.target.closest('#pantallaBtn')) return; const d = document; d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {}); });
document.addEventListener('fullscreenchange', () => { const b = $('pantallaBtn'); if (b) b.textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'; });
if (!document.documentElement.requestFullscreen) $('pantallaBtn')?.remove();   // iPhone: se consigue añadiendo el juego a la pantalla de inicio
const layers = { cRoads: 'roads', cRiv: 'riv', cAir: 'air', cPort: 'port', cEn: 'energy', cSky: 'skyOn', cLab: 'labels', cCity: 'cities', cUrb: 'urb', cInd: 'ind' };
function syncLayers() { for (const [id, k] of Object.entries(layers)) S[k] = $(id).checked; $('leg').hidden = !S.energy; shared.sky.value = S.skyOn ? 1 : 0; applyCam(); }
for (const id in layers) $(id).onchange = syncLayers;
// Desplegables de la barra: «Mapa» (capas) y «Militar» (activos de tu país). Solo uno abierto a la vez
const MENUS = { mapaBtn: 'capas', milBtn: 'fuerzas' };
function menu(btn) { // btn = id del botón a abrir, o null para cerrar todos
  for (const [b, p] of Object.entries(MENUS)) { $(p).hidden = b !== btn; $(b).setAttribute('aria-expanded', b === btn); }
  if (btn === 'milBtn') pintaFuerzas();
}
const menuAbierto = () => Object.values(MENUS).some(p => !$(p).hidden);
for (const b in MENUS) $(b).onclick = () => menu($(MENUS[b]).hidden ? b : null);
addEventListener('pointerdown', e => { if (menuAbierto() && !e.target.closest('.menu')) menu(null); });
$('fuerzas').addEventListener('click', e => {
  const v = e.target.closest('[data-ab]'); if (v) { const k = v.dataset.ab; FZ_AB.has(k) ? FZ_AB.delete(k) : FZ_AB.add(k); pintaFuerzas(); $('fuerzas').querySelector(`[data-ab="${k}"]`)?.focus({ preventScroll: true }); return; }
  const t = e.target.closest('[data-tipo]'), li = e.target.closest('[data-g]'); if (!t && !li) return;
  muestraGrupos(t ? gruposDe(t.dataset.tipo) : gruposDe().filter(g => g.id === +li.dataset.g), e.shiftKey || e.metaKey || e.ctrlKey);
});
$('fuerzas').addEventListener('change', e => { const k = e.target.dataset?.k; if (k) { S.uOff[k] = !e.target.checked; pintaFuerzas(); $('fuerzas').querySelector(`[data-k="${k}"]`)?.focus({ preventScroll: true }); dirty = true; snap(); } });
// Selecciona unos grupos desde el menú «Militar» y los enseña en el mapa, aunque su tipo estuviera oculto. En móvil el menú
// se cierra para que se vean: debajo queda la ficha de órdenes
function muestraGrupos(L, sumar) {
  if (!L.length) return;
  if (!sumar) SEL = new Set(L.map(g => g.id));
  else if (L.every(g => SEL.has(g.id))) L.forEach(g => SEL.delete(g.id));
  else L.forEach(g => SEL.add(g.id));
  for (const g of L) S.uOff[g.k] = false;
  if (S.foco === 'economia') { S.foco = 'todo'; pintaFoco(); applyCam(); }   // en la vista de economía no se dibujan unidades
  CANT = 0; TIPO = null; BLANCO = null; apuntar(false); if (MOVIL.matches) menu(null);
  pintaOrdenes(); dirty = true; snap(); sonidoSel(); encuadra(L); if (!$('fuerzas').hidden) pintaFuerzas();
}

// ---------- Unidades desplegadas en el mapa (solo las del jugador) ----------
// Despliegue provisional: tierra en las ciudades más pobladas, aire en las bases aéreas militares
// (o en los aeropuertos grandes si no hay) y mar en los puertos principales. Cada tipo ocupa
// una base por cada POR_BASE unidades, hasta MAX_BASES.
// Pintado: en cada sitio, menos de GRUPO unidades de un tipo se dibujan una a una; desde GRUPO,
// un solo icono con un globo con el número. Los sitios que se juntan en pantalla se funden y suman.
const DESPLIEGA = {
  tierra: ['tanques'],
  aire: ['aviones_combate', 'helicopteros_ataque', 'drones'],
  mar: ['portaaviones', 'cruceros', 'destructores', 'fragatas', 'corbetas', 'buques_anfibios', 'submarinos_nucleares', 'submarinos_convencionales'],
  personal: ['efectivos_activos', 'reservistas', 'paramilitares', 'espias'],
  misiles: ['baterias_antiaereas', 'srbm', 'srbm_racimo', 'antisubmarinos', 'mrbm', 'irbm', 'nuclear_tactico', 'nuclear_medio', 'cabezas_nucleares', 'termonuclear'],
};
// Personal: repartido por todo el país en proporción al peso de cada sitio (capital ×3, bases militares ×2,
// grandes ciudades y puertos ×1,5, resto ×1). max = sitios como mucho; min = personas mínimas por sitio
const PERSONAL = { efectivos_activos: { max: 10, min: 500 }, paramilitares: { max: 8, min: 500 }, reservistas: { max: 6, min: 500 }, espias: { max: 6, min: 3 } };
const SITIOS_PERSONAL = 10;
const COMPACTO = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
const COMPACTO0 = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 0 });
const corto = c => c >= 1e5 ? COMPACTO0.format(c) : c >= 1e4 ? COMPACTO.format(c) : fmt(c);   // 15 275 → «15,3 mil» en el globo; la ficha da la cifra exacta
const DOM_DE = Object.fromEntries(Object.entries(DESPLIEGA).flatMap(([d, ks]) => ks.map(k => [k, d])));
const ICO = Object.fromEntries(ACTIVOS.flatMap(([, l]) => l.map(([k, nom, ico]) => [k, { nom, ico }])));
const POR_BASE = 25, MAX_BASES = 8, GRUPO = 5, POR_FILA = 5;
// Tamaño de los iconos de unidades según el zoom: el normal hasta ZOOM_ICO y, al acercar, crece hasta ×1,75 con el zoom
// completo (Miguel). Separaciones, filas, fusión de sitios y zona que se puede tocar crecen igual (KI), para que no se monten
const ZOOM_ICO = 6, ICO_MAX = 1.75;
// El reparto (qué sitios se funden, qué cabe) se decide por escalones de zoom con holgura (ZR), no en cada fotograma: así no va y
// viene en el límite. KI es la escala en ese escalón y ESC, los px de pantalla por radián de globo; --ki, la del zoom exacto
let KI = 1, JUNTAR_PX = 54, PASO = 48, FILA = 62, ZR = 0, ZE = 1, ESC = 1, KV = 1;
const kiDe = z => 1 + (ICO_MAX - 1) * Math.min(1, Math.max(0, Math.log(z / ZOOM_ICO) / Math.log(ZMAX / ZOOM_ICO)));
const escDe = z => innerHeight / 2 / Math.tan(FOV * Math.PI / 360) * (R + .3) / ((fitDist() - R) / z - .3), PASO_ZR = Math.log(1.1);
const zPaso = i => Math.min(ZMAX, Math.exp(i * PASO_ZR)), ponEscala = z => { ZE = z; KI = kiDe(z); ESC = escDe(z); JUNTAR_PX = 54 * KI; PASO = 48 * KI; FILA = 62 * KI; };
function escalaIconos() {
  if (!ZR || Math.abs(Math.log(S.zoom / ZR)) > PASO_ZR * .7) ZR = zPaso(Math.round(Math.log(S.zoom) / PASO_ZR));
  ponEscala(ZR);
  const k = kiDe(S.zoom); KV = k / KI; $('unidades').style.setProperty('--ki', k.toFixed(3));
}
// (g.res: unidades que tienen aquí su base y están fuera; se les guarda el hueco para que las demás no se muevan)
// Iconos de un grupo, en filas de POR_FILA. Cada icono reserva el ancho de su globo (va centrado encima)
// Vida de referencia de un grupo para su barra: con las unidades que empezó, para que se noten las bajas; los aviones en su
// base, con las que quedan, para que se vea cómo se reparan
const vidaRef = g => (CU[g.k].repara_base && g.estado === 'base' ? g.n : g.nMax) * CU[g.k].vida;
const CON_ESTADO = new Set(['aviones_combate']);   // barra de vida siempre visible en el mapa, y vida y munición en % en la ficha
// Formación (g.fo): c, iconos por fila; f y h, separación entre iconos y entre filas. Los barcos navegan juntos: con la normal,
// una flota ocupaba 240 px y junto a la costa sus extremos parecían ir por tierra (Miguel). Si aun así alguno pisa tierra, se
// aprietan en bloque y, si tampoco, un solo icono
const FORMA = { c: 3, f: .85, h: .85 }, JUNTOS = { c: 3, f: .6, h: .7 }, PRIETOS = { c: 3, f: .52, h: .52 };
const altoFila = (fo = FORMA) => FILA * fo.h, arriba = (fo, n) => (n - 1) / 2 * altoFila(fo);   // las filas se centran en su punto
// Cada icono, en su lugar (Miguel): ninguno se pinta a más de TOPE px (× KI) de su sitio real para hacer hueco a otro; si no cabe, se
// agrupa. Los barcos en puerto, TOPE_MAR: tienen que quedar en el agua
const TOPE = 30, TOPE_MAR = 46, enLugar = (H, tope = TOPE) => H.every(([x, y]) => Math.hypot(x, y) <= tope * KI + .5);
const ancho = (it, f = 1) => Math.max(PASO * f, ((it.largo ?? it.badge) || '').length * 6.6 + (it.badge || it.largo ? 18 : 0));
function itemsDe(g) {
  const items = [];
  for (const k of Object.keys(DOM_DE)) {
    const c = g.t.get(k) || 0, tot = c + (g.res?.get(k) || 0); if (!tot) continue;
    const info = { k, total: c, det: g.det.get(k) };
    if (tot < (g.aa ? 2 : GRUPO)) for (let i = 0; i < tot; i++) items.push({ k, badge: '', vacio: i >= c, info: { ...info, uno: i + 1 } });
    else items.push({ k, badge: c ? corto(c) : '', largo: corto(tot), vacio: !c, info });
  }
  const filas = [], fo = g.fo || FORMA; if (fo === PRIETOS) items.sort((a, b) => !!b.badge - !!a.badge);   // los que llevan globo, delante: si no, taparía a los de la fila de arriba
  for (let i = 0; i < items.length; i += fo.c) { const r = items.slice(i, i + fo.c); for (const it of r) it.w = ancho(it, fo.f); filas.push({ r, w: r.reduce((s, it) => s + it.w, 0) }); }
  return filas;
}
function bases(sob) {
  const mio = o => byId.get(o)?.jug === sob, p = a => ({ u: a.x, v: a.y, nombre: a.nombre });
  const ciudades = [];
  for (const c of CIU.ciudades) { // ya vienen ordenadas por población
    if (ciudades.length >= MAX_BASES) break;
    const [u, v, nombre] = c; if (mio(terrCiudad(c))) ciudades.push({ u, v, nombre });
  }
  const aerop = AIR.filter(a => mio(a.pais)).sort((a, b) => a.cat - b.cat);
  let aire = aerop.filter(a => a.militar);
  if (aire.length < 2) aire = aire.concat(aerop.filter(a => !a.militar && a.cat === 0));
  const tierra = ciudades.length ? ciudades : aire.slice(0, MAX_BASES).map(p);
  aire = aire.length ? aire.slice(0, MAX_BASES).map(p) : tierra;
  const mar = PORT.filter(a => mio(a.pais)).sort((a, b) => a.rango - b.rango).slice(0, MAX_BASES).map(p);
  return { tierra, aire, mar, personal: sitiosPersonal(mio, aerop, mar), misiles: tierra };
}
// Sitios del personal: la capital primero y después, uno a uno, el candidato que más lejos queda de los ya
// elegidos (multiplicado por la raíz de su peso), para cubrir todo el territorio favoreciendo lo estratégico
function sitiosPersonal(mio, aerop, mar) {
  const cand = []; let n = 0;
  for (const c of CIU.ciudades) {
    if (n >= 40) break;
    const [u, v, nombre, pob, cap] = c; if (mio(terrCiudad(c))) { cand.push({ u, v, nombre, peso: cap ? 3 : pob >= 1e6 ? 1.5 : 1, cap }); n++; }
  }
  for (const a of aerop) if (a.militar) cand.push({ u: a.x, v: a.y, nombre: a.nombre, peso: 2 });
  for (const m of mar.slice(0, 3)) cand.push({ ...m, peso: 1.5 });
  if (!cand.length) return [];
  for (const c of cand) c.p = toXYZ(c.u, c.v).normalize();
  const out = [cand.find(c => c.cap) || cand.reduce((a, b) => b.peso > a.peso ? b : a)];
  while (out.length < Math.min(SITIOS_PERSONAL, cand.length)) {
    let best = null, bs = 0;
    for (const c of cand) {
      if (out.includes(c)) continue;
      const d = Math.min(...out.map(o => Math.acos(Math.min(1, c.p.dot(o.p)))));
      const s = d * Math.sqrt(c.peso);
      if (s > bs) { bs = s; best = c; }
    }
    if (!best) break;
    out.push(best);
  }
  return out;
}
// Reparto proporcional a los pesos con restos mayores (la suma cuadra exacta)
function reparte(total, sitios) {
  const W = sitios.reduce((s, c) => s + c.peso, 0), raw = sitios.map(c => total * c.peso / W), r = raw.map(Math.floor);
  let falta = total - r.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - r[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (falta > 0) { r[i]++; falta--; } });
  return r;
}
function despliegue(n) {
  const B = bases(n.id), out = [];
  for (const [k, dom] of Object.entries(DOM_DE)) {
    const total = activo(n, k), L = B[dom]; if (!total || !L.length) continue;
    if (PERSONAL[k]) {
      const { max, min } = PERSONAL[k], S2 = L.slice(0, Math.max(1, Math.min(max, L.length, Math.floor(total / min))));
      reparte(total, S2).forEach((c, i) => { if (c) out.push({ k, n: c, w: toXYZ(S2[i].u, S2[i].v, .3), lugar: S2[i].nombre }); });
      continue;
    }
    // los barcos se reparten entre varios puertos (al menos tres si hay barcos para ello), no todos en el primero
    const nb = Math.max(1, Math.min(L.length, dom === 'mar' ? Math.max(Math.ceil(total / POR_BASE), Math.min(total, 3)) : Math.ceil(total / POR_BASE)));
    for (let i = 0; i < nb; i++) {
      const c = Math.floor(total / nb) + (i < total % nb ? 1 : 0);
      if (c) out.push({ k, n: c, w: toXYZ(L[i].u, L[i].v, .3), lugar: L[i].nombre });
    }
  }
  return out;
}
// ---------- Ejército del jugador: grupos con estado, órdenes, movimiento y combate ----------
// Cada grupo es un tipo de unidad en un sitio: { id, k, n, hp, base, lugar, pos, estado, obj, objNom, radio }.
// pos/base/obj son vectores unitarios [x,y,z]. Estados: base, ruta (va a atacar), atacando, regreso, defensa, oculto, espera.
// Valores de combate en combate.json (vida, ataque, disparos por día, alcance, velocidad, contra qué dispara).
const CU = COMB.unidades, CI = COMB.instalaciones, RT = 6371;
const V3 = a => new THREE.Vector3(a[0], a[1], a[2]);
const A3 = v => [v.x, v.y, v.z];
// Distancia sobre la esfera. Con atan2 (y no acos del producto escalar) es exacta a pocos metros y no depende de que
// los vectores midan exactamente 1: los puntos de carretera vienen de Float32 y con acos quedaba un error de varios km
// que impedía a las unidades dar por alcanzado un punto de su ruta (se quedaban girando alrededor).
const _cruz = new THREE.Vector3();
const angKm = (a, b) => Math.atan2(_cruz.crossVectors(a, b).length(), a.dot(b)) * RT;
// ---------- Rutas: carreteras para las tropas terrestres, mar para los barcos, línea recta para lo que vuela ----------
// Tierra: grafo de la red de carreteras de Natural Earth (incluidos los ferris), con A* y componentes conexas.
// Mar: rejilla de 1024 × 512 celdas (~40 km) sacada de la textura de ids (zona ≠ tierra), con los canales y estrechos
// que esa resolución cerraría abiertos a mano. Lo que vuela va en línea recta.
const GIRA = new Set(['tanques', 'aviones_combate', 'helicopteros_ataque', 'drones', 'portaaviones', 'cruceros', 'destructores', 'fragatas', 'corbetas', 'buques_anfibios', 'submarinos_nucleares', 'submarinos_convencionales']);
const POR_CARRETERA = new Set(['tanques', 'baterias_antiaereas', 'efectivos_activos', 'reservistas', 'paramilitares', 'espias', 'srbm', 'srbm_racimo', 'antisubmarinos', 'mrbm', 'irbm', 'nuclear_tactico', 'nuclear_medio', 'cabezas_nucleares', 'termonuclear']);
const ES_MISIL = k => !!CU[k]?.misil;
const SOLO_SUB = k => CU[k]?.misil?.solo === 'sub';   // misiles antisubmarinos: solo se lanzan contra un submarino que tengas a la vista
const misilVale = (k, kb) => CU[k].misil.contra[CU[kb].clase] ?? 1;   // eficacia de un misil contra una unidad (0: no le hace nada)
const ES_AA = k => !!CU[k]?.antimisil;   // baterías antiaéreas: defienden desde su sitio, siempre con su propio alcance (no patrullan)
const medio = k => POR_CARRETERA.has(k) ? 'tierra' : ['mar', 'sub'].includes(CU[k].clase) ? 'mar' : 'aire';
const uvVec = (u, v) => { const ph = u * Math.PI * 2, th = v * Math.PI, s = Math.sin(th); return [-Math.cos(ph) * s, Math.cos(th), Math.sin(ph) * s]; };
const angA = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
// Cola de prioridad mínima (montículo binario) para A*
function Monticulo() {
  const k = [], v = [];
  return {
    get size() { return k.length; },
    push(pri, x) { k.push(pri); v.push(x); let i = k.length - 1; while (i) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; } },
    pop() {
      const top = v[0], lk = k.pop(), lv = v.pop();
      if (k.length) { k[0] = lk; v[0] = lv; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < k.length && k[l] < k[m]) m = l; if (r < k.length && k[r] < k[m]) m = r; if (m === i) break; [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m; } }
      return top;
    },
  };
}
// --- Red de carreteras (se construye la primera vez que hace falta) ---
let RED = null;
function redCarreteras() {
  if (RED) return RED;
  const t0 = performance.now(), id = new Map(), U = [], V = [], A = [], B = [];
  const nodo = (x, y) => { const key = x * 65536 + y; let n = id.get(key); if (n === undefined) { n = U.length; id.set(key, n); U.push(x / 65535); V.push(y / 65535); } return n; };
  for (const nm of ['carreteras_0', 'carreteras_1', 'carreteras_2', 'carreteras_3']) {
    const q = LINES[nm];
    for (let i = 0; i < q.length; i += 4) { const a = nodo(q[i], q[i + 1]), b = nodo(q[i + 2], q[i + 3]); if (a !== b) { A.push(a); B.push(b); } }
  }
  const N = U.length, P = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) P.set(uvVec(U[i], V[i]), i * 3);
  const vec = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  // Rejilla de 0,5° para buscar nodos cercanos
  const celda = new Map(), ck = (u, v) => Math.floor(u * 720) * 1000 + Math.floor(v * 360);
  for (let i = 0; i < N; i++) { const k = ck(U[i], V[i]); let l = celda.get(k); if (!l) celda.set(k, l = []); l.push(i); }
  // En los datos, muchas carreteras se tocan sin compartir el mismo punto (cruces en T, enlaces): cada final suelto
  // (nodo con un solo tramo) se une al nodo más cercano de otra carretera a menos de 3 km
  const grado = new Int32Array(N); for (let i = 0; i < A.length; i++) { grado[A[i]]++; grado[B[i]]++; }
  const vecino = new Int32Array(N).fill(-1); for (let i = 0; i < A.length; i++) { vecino[A[i]] = B[i]; vecino[B[i]] = A[i]; }
  const maxA = 3 / RT; let enlaces = 0;
  for (let i = 0; i < N; i++) {
    if (grado[i] !== 1) continue;
    const pi = vec(i), cu = Math.floor(U[i] * 720), cv = Math.floor(V[i] * 360); let best = -1, bd = maxA;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = celda.get(((cu + a + 720) % 720) * 1000 + cv + b); if (!l) continue;
      for (const j of l) { if (j === i || j === vecino[i]) continue; const d = angA(pi, vec(j)); if (d < bd) { bd = d; best = j; } }
    }
    if (best >= 0) { A.push(i); B.push(best); enlaces++; }
  }
  // Adyacencia compacta (CSR) con el peso en km
  const deg = new Int32Array(N + 1); for (let i = 0; i < A.length; i++) { deg[A[i] + 1]++; deg[B[i] + 1]++; }
  for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
  const ady = new Int32Array(deg[N]), peso = new Float32Array(deg[N]), pos = deg.slice(0, N);
  for (let i = 0; i < A.length; i++) {
    const w = angA(vec(A[i]), vec(B[i])) * RT;
    ady[pos[A[i]]] = B[i]; peso[pos[A[i]]++] = w; ady[pos[B[i]]] = A[i]; peso[pos[B[i]]++] = w;
  }
  // Componentes conexas (para descartar al momento lo que no tiene ruta)
  const comp = new Int32Array(N).fill(-1); let nc = 0; const pila = [];
  for (let i = 0; i < N; i++) if (comp[i] < 0) { comp[i] = nc; pila.push(i); while (pila.length) { const x = pila.pop(); for (let j = deg[x]; j < deg[x + 1]; j++) if (comp[ady[j]] < 0) { comp[ady[j]] = nc; pila.push(ady[j]); } } nc++; }
  RED = { N, U, V, P, vec, deg, ady, peso, comp, celda, g: new Float64Array(N), prev: new Int32Array(N), marca: new Uint32Array(N), ronda: 0 };
  console.info(`Red de carreteras: ${N} nodos, ${A.length} tramos (${enlaces} enlaces añadidos), ${nc} componentes, ${Math.round(performance.now() - t0)} ms`);
  return RED;
}
function nodoCercano(p, maxKm) { // p: [x,y,z]
  const R_ = redCarreteras(), [u, v] = toUV(V3(p)), cu = Math.floor(u * 720), cv = Math.floor(v * 360);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= 6 && best < 0 || r <= 1; r++) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
      const l = R_.celda.get(((cu + a + 720) % 720) * 1000 + cv + b); if (!l) continue;
      for (const i of l) { const d = angA(p, R_.vec(i)) * RT; if (d < bd) { bd = d; best = i; } }
    }
    if (r >= 6) break;
  }
  return best >= 0 && bd <= maxKm ? best : -1;
}
function rutaCarretera(desde, hasta) {
  const R_ = redCarreteras(), s = nodoCercano(desde, 60), t = nodoCercano(hasta, 60);
  if (s < 0) return { motivo: 'no hay carreteras cerca de donde están' };
  if (t < 0) return { motivo: 'no hay carreteras cerca del destino' };
  if (R_.comp[s] !== R_.comp[t]) return { motivo: 'no hay conexión por carretera hasta allí' };
  const ronda = ++R_.ronda, { g, prev, marca, deg, ady, peso } = R_, meta = R_.vec(t), h = i => angA(R_.vec(i), meta) * RT;
  const H = Monticulo(); g[s] = 0; prev[s] = -1; marca[s] = ronda; H.push(h(s), s);
  let n = 0;
  while (H.size) {
    const x = H.pop(); if (x === t) break; if (++n > 2e6) return { motivo: 'ruta demasiado larga' };
    for (let j = deg[x]; j < deg[x + 1]; j++) {
      const y = ady[j], ng = g[x] + peso[j];
      if (marca[y] !== ronda || ng < g[y]) { marca[y] = ronda; g[y] = ng; prev[y] = x; H.push(ng + h(y), y); }
    }
  }
  if (marca[t] !== ronda) return { motivo: 'no hay conexión por carretera hasta allí' };
  const pts = []; for (let x = t; x >= 0; x = prev[x]) pts.push(R_.vec(x));
  pts.reverse(); pts.push(hasta);
  return { ruta: diezma(pts, 1.5) };
}
// Quita puntos a menos de km del anterior (las carreteras tienen muchos vértices)
function diezma(pts, km) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) if (i === pts.length - 1 || angA(out[out.length - 1], pts[i]) * RT >= km) out.push(pts[i]);
  return out.map(p => p.map(x => +x.toFixed(6)));
}
// --- Rejilla de mar ---
const MX = 1024, MY = 512; let MAR = null;
function rejillaMar() {
  if (MAR) return MAR;
  const t0 = performance.now(), m = new Uint8Array(MX * MY), bx = IW / MX, by = IH / MY;
  for (let y = 0; y < MY; y++) for (let x = 0; x < MX; x++) {
    let agua = 0;
    for (let j = 0; j < by && !agua; j++) for (let i = 0; i < bx; i++) { const k = (y * by + j) * IW + x * bx + i; if ((IDS[k] >> 12 & 3) !== 3) { agua = 1; break; } }
    m[y * MX + x] = agua;
  }
  // Canales y estrechos que a esta resolución quedarían cerrados (lon, lat)
  const canales = [[[32.30, 31.27], [32.57, 29.93]], [[-79.92, 9.38], [-79.53, 8.88]], [[28.98, 41.00], [29.12, 41.23]],
    [[26.20, 40.03], [26.70, 40.45]], [[27.0, 40.6], [29.0, 41.0]], [[9.10, 54.35], [10.15, 54.40]], [[22.98, 37.93], [23.0, 37.95]]];
  for (const [[l0, a0], [l1, a1]] of canales) for (let i = 0; i <= 40; i++) {
    const lon = l0 + (l1 - l0) * i / 40, lat = a0 + (a1 - a0) * i / 40, [u, v] = lonLatToUV(lon, lat);
    m[Math.min(MY - 1, Math.floor(v * MY)) * MX + Math.floor(u * MX) % MX] = 1;
  }
  const comp = new Int32Array(MX * MY).fill(-1); let nc = 0;
  for (let i = 0; i < MX * MY; i++) if (m[i] && comp[i] < 0) {
    const pila = [i]; comp[i] = nc;
    while (pila.length) { const c = pila.pop(), x = c % MX, y = (c / MX) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy; if (yy < 0 || yy >= MY) continue; const n = yy * MX + (x + dx + MX) % MX; if (m[n] && comp[n] < 0) { comp[n] = nc; pila.push(n); } } }
    nc++;
  }
  MAR = { m, comp, g: new Float64Array(MX * MY), prev: new Int32Array(MX * MY), marca: new Uint32Array(MX * MY), ronda: 0 };
  console.info(`Rejilla de mar: ${nc} masas de agua, ${Math.round(performance.now() - t0)} ms`);
  return MAR;
}
const celdaDe = p => { const [u, v] = toUV(V3(p)); return Math.min(MY - 1, Math.floor(v * MY)) * MX + Math.min(MX - 1, Math.floor(u * MX)); };
const vecCelda = c => uvVec((c % MX + .5) / MX, (((c / MX) | 0) + .5) / MY);
function aguaCercana(c, maxCeldas) { // celda de agua más cercana (anillos crecientes)
  const M = rejillaMar(); if (M.m[c]) return c;
  const x0 = c % MX, y0 = (c / MX) | 0;
  for (let r = 1; r <= maxCeldas; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const y = y0 + b; if (y < 0 || y >= MY) continue;
    const n = y * MX + (x0 + a + MX) % MX; if (M.m[n]) return n;
  }
  return -1;
}
function rutaMar(desde, hasta) {
  const M = rejillaMar(), s = aguaCercana(celdaDe(desde), 4), t = aguaCercana(celdaDe(hasta), 8);
  if (s < 0) return { motivo: 'no están junto al mar' };
  if (t < 0) return { motivo: 'el destino está demasiado lejos de la costa' };
  if (M.comp[s] !== M.comp[t]) return { motivo: 'no hay ruta por mar hasta allí' };
  const ronda = ++M.ronda, { g, prev, marca } = M, meta = vecCelda(t), h = c => angA(vecCelda(c), meta) * RT;
  const dyKm = Math.PI * RT / MY, H = Monticulo(); g[s] = 0; prev[s] = -1; marca[s] = ronda; H.push(h(s), s);
  while (H.size) {
    const c = H.pop(); if (c === t) break;
    const x = c % MX, y = (c / MX) | 0, dxKm = 2 * Math.PI * RT * Math.cos(((y + .5) / MY - .5) * Math.PI) / MX;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const yy = y + dy; if (yy < 0 || yy >= MY) continue;
      const n = yy * MX + (x + dx + MX) % MX; if (!M.m[n]) continue;
      const ng = g[c] + Math.hypot(dx * dxKm, dy * dyKm);
      if (marca[n] !== ronda || ng < g[n]) { marca[n] = ronda; g[n] = ng; prev[n] = c; H.push(ng + h(n), n); }
    }
  }
  if (marca[t] !== ronda) return { motivo: 'no hay ruta por mar hasta allí' };
  const celdas = []; for (let c = t; c >= 0; c = prev[c]) celdas.push(c);
  celdas.reverse();
  // Suaviza: desde cada punto, salta al más lejano que se ve en línea recta sin pisar tierra
  const visible = (a, b) => { const ax = a % MX, ay = (a / MX) | 0, bxx = b % MX, byy = (b / MX) | 0; let ddx = bxx - ax; if (ddx > MX / 2) ddx -= MX; if (ddx < -MX / 2) ddx += MX; const n = Math.max(Math.abs(ddx), Math.abs(byy - ay)) * 2; for (let i = 1; i < n; i++) { const xx = Math.round(ax + ddx * i / n), yy = Math.round(ay + (byy - ay) * i / n); if (!M.m[yy * MX + (xx + MX) % MX]) return false; } return true; };
  const pts = [desde]; let i = 0;
  while (i < celdas.length - 1) { let j = celdas.length - 1; while (j > i + 1 && !visible(celdas[i], celdas[j])) j--; pts.push(vecCelda(celdas[j])); i = j; }
  if (M.m[celdaDe(hasta)]) pts.push(hasta);   // si el destino es agua, llegan hasta él; si es tierra, a la costa más cercana
  return { ruta: diezma(pts, .5) };
}
// Ruta de un grupo hasta un punto según por dónde se mueve
function rutaPara(g, hasta) {
  const m = medio(g.k);
  if (m === 'aire') return { ruta: [hasta] };
  if (m === 'tierra' && rejillaMar() && idAt(...toUV(V3(hasta))).z !== 3) return { motivo: 'las tropas terrestres no pueden ir al mar' };
  return m === 'tierra' ? rutaCarretera(g.pos, hasta) : rutaMar(g.pos, hasta);
}
const kmRuta = (p, ruta) => { let km = 0, a = p; for (const b of ruta) { km += angA(a, b) * RT; a = b; } return km; };

// --- Bases: dónde se guardan, repostan y reparan tus unidades ---
// Base de un grupo: g.base y g.lugar, adonde vuelve. Si reposta en otra (la más cercana), g.origen recuerda la suya.
// Sirven las ciudades (tierra y personal), las bases aéreas y grandes aeropuertos, los puertos y las bases militares que
// crees en países conquistados (S.bases = [{ id, nombre, u, v, pos, pais, mar, ini, lista, ok }]).
// Una orden dada en pausa se cumple en cuanto se reanuda el juego (Miguel): sale sin el tiempo de preparación. Hasta entonces
// (g.sale es la hora en que está parado el reloj) el grupo sigue donde estaba y no cuenta como en viaje
const enViaje = g => ['ruta', 'mov', 'regreso'].includes(g.estado) && !(g.sale >= ahora());
const prepara = k => TJ?.pausa ? 0 : (CU[k].preparacion_h || 0) * 36e5;   // ms de juego entre la orden y la salida
const alReanudar = () => TJ?.pausa ? ' en cuanto reanudes el juego' : '';
const casa = g => g.origen || { pos: g.base, lugar: g.lugar };
let basesMias = { clave: null };
function misBases(dom) {
  const yo = S.jugador?.pais; if (!yo) return [];
  const clave = [yo, ...Object.entries(S.conquistas || {}).flat(), ...(S.bases || []).map(b => b.id + !!b.ok)].join();
  if (basesMias.clave !== clave) {
    const mio = o => byId.get(o)?.jug === yo, propio = o => byId.get(o)._jug0 === yo || !byId.get(o)._jug0 ? 0 : 1;
    const de = (id, u, v, nombre, orden, o) => ({ id, u, v, nombre, orden: propio(o) * 1e3 + orden, pos: A3(toXYZ(u, v).normalize()) });
    const ciu = [];
    CIU.ciudades.forEach((c, i) => { const [u, v, nombre, , cap] = c, o = terrCiudad(c); if (mio(o)) ciu.push(de('c' + i, u, v, nombre, cap ? -1 : ciu.length, o)); });
    const aire = AIR.map((a, i) => [a, i]).filter(([a]) => mio(a.pais) && (a.militar || a.cat === 0)).map(([a, i]) => de('a' + i, a.x, a.y, a.nombre, a.militar ? a.cat : 10 + a.cat, a.pais));
    const mar = PORT.map((p, i) => [p, i]).filter(([p]) => mio(p.pais)).map(([p, i]) => de('p' + i, p.x, p.y, p.nombre, p.rango, p.pais));
    const mias = (S.bases || []).filter(b => b.ok).map(b => ({ ...b, orden: 500 })), ord = L => L.sort((a, b) => a.orden - b.orden);
    const mil = aire.filter(b => AIR[+b.id.slice(1)].militar).map(b => ({ ...b, orden: b.orden + 200 }));
    basesMias = { clave, tierra: ord([...ciu, ...mias]), aire: ord([...(aire.length ? aire : ciu), ...mias]), mar: ord([...mar, ...mias.filter(b => b.mar)]), personal: ord([...ciu, ...mil, ...mias]), misiles: ord([...ciu, ...mil, ...mias]) };
  }
  return (basesMias[dom] || []).filter(b => !(S.danos?.[b.id]?.hp <= 0));
}
const destruida = pos => Object.values(S.danos || {}).some(r => r.hp <= 0 && angKm(V3(r.pos), V3(pos)) < 1);
const masCercanas = (g, L = misBases(DOM_DE[g.k])) => { const p = V3(g.pos); return L.map(b => [angKm(p, V3(b.pos)), b]).sort((a, b) => a[0] - b[0]); };
// Base a la que iría un grupo y su ruta. modo: 'origen', 'cercana' o una base concreta. Si la suya está destruida, la más cercana
function eligeBase(g, modo) {
  const ruta = b => { if (angKm(V3(g.pos), V3(b.pos)) < 1) return { b, ruta: [] }; const r = rutaPara(g, b.pos).ruta; return r && { b, ruta: r.map(p => [...p]) }; };
  if (modo && typeof modo === 'object') return ruta(modo) || null;
  const c = casa(g), suya = { pos: c.pos, nombre: c.lugar }, viva = !destruida(c.pos);
  if (modo !== 'cercana' && viva) { const r = ruta(suya); if (r) return r; }
  for (const [, b] of masCercanas(g, [...misBases(DOM_DE[g.k]), ...(viva ? [suya] : [])]).slice(0, 8)) { const r = ruta(b); if (r) return r; }
  return null;
}
// Pone un grupo rumbo a una base. fija: traslado, esa base pasa a ser la suya
function rumboABase(g, { b, ruta }, fija, sale = ahora()) {
  const c = casa(g);
  g.base = [...b.pos]; g.lugar = b.nombre; g.obj = null; g.tras = !!fija; delete g.blanco; delete g.contra; quitaAlerta(g);
  if (fija || angKm(V3(c.pos), V3(b.pos)) < 1) delete g.origen; else g.origen = c;
  if (ruta.length) { g.estado = 'regreso'; g.ruta = ruta; g.sale = sale; } else { g.estado = 'base'; g.ruta = null; g.pos = [...g.base]; g.tras = false; }
}
const PREP = g => enViaje(g) ? g.sale : ahora() + prepara(g.k);
function volverABase(modo) {
  let L = sel(); if (!L.length) return;
  const fija = typeof modo === 'object', plan = new Map(); let sin = 0;
  L = L.filter(g => { const r = eligeBase(g, modo); if (!r) { sin++; return false; } plan.set(g.id, r); return true; });
  if (sin) aviso(`${sin === 1 ? 'Un grupo no tiene' : sin + ' grupos no tienen'} ruta hasta esa base`, 'malo');
  if (!L.length) return;
  L = separa(L, Math.min(CANT || Infinity, L.reduce((s, g) => s + g.n, 0)));
  for (const g of L) { if (S.alerta) g.libre = true; const r = plan.get(g._orig ?? g.id) || plan.get(g.id); rumboABase(g, { b: r.b, ruta: r.ruta.map(p => [...p]) }, fija, PREP(g)); }
  const a = L[0]; aviso(fija ? `${fmt(L.reduce((s, g) => s + g.n, 0))} unidades se trasladan a ${a.lugar}${alReanudar()}: será su nueva base` : `Vuelven a ${[...new Set(L.map(g => g.lugar))].slice(0, 3).join(', ')}${alReanudar()}`);
  SEL = new Set(L.map(g => g.id)); CANT = 0; VOLVER = false; pintaOrdenes(); dirty = true; snap();
}
// Crear una base militar en un país conquistado: se elige el punto en el mapa
const BASE = COMB.bases;
let CONSTR = null, VOLVER = false;   // CONSTR: lo que se va a construir donde pulses: { base: país } o { central: número en CEN.tipos }
const construir = p => CONSTR?.central != null ? construirCentral(p) : construirBase(p);
// Aviso fijo mientras se elige el sitio, con su ✕ para cancelar (en el móvil no hay tecla Esc)
function pintaObra() {
  const el = $('obra'); if (!CONSTR) { el.hidden = true; return; }
  const T = CONSTR.central != null ? CEN.tipos[CONSTR.central] : null;
  el.innerHTML = `${CERRAR}<div class="fi-cab"><img src="${T ? enIco(T.tipo) : M + '36_cuartel_general.svg'}" alt=""><div><b>${T ? `${EN_NOM[T.tipo]} · ${musd(T.precio_musd * 1e6)}` : `Base militar · ${musd(BASE.precio_musd * 1e6)}`}</b>
    <span>${TACTIL ? 'Toca' : 'Pulsa'} en el mapa dónde construirla: en tierra, ${T ? 'en tu país o en uno que hayas conquistado' : `en ${esc(SOB.get(CONSTR.base).nombre)}`}${TACTIL ? '' : ' · Esc para cancelar'}</span></div></div>`;
  el.hidden = false;
}
$('obra').addEventListener('click', e => { if (e.target.closest('.cerrar')) apuntar(false); });
function empiezaBase(pais) {
  if (BASE.precio_musd * 1e6 > (S.fondos || 0)) { aviso(`Fondos insuficientes: una base cuesta ${musd(BASE.precio_musd * 1e6)}`, 'malo'); return; }
  SEL.clear(); pintaOrdenes(); CONSTR = { base: pais }; apuntar('construir');
  const f = mainFeat(pais); if (f?.caja) focusBox(f.caja);
}
function cercaDelMar(p, km) {
  const e1 = new THREE.Vector3(0, 1, 0).cross(p).normalize(), e2 = p.clone().cross(e1);
  for (const r of [.35, .7, 1]) for (let i = 0; i < 16; i++) { const a = r * km / RT, q = p.clone().addScaledVector(e1, Math.cos(i * Math.PI / 8) * a).addScaledVector(e2, Math.sin(i * Math.PI / 8) * a).normalize(); if (idAt(...toUV(q)).z !== 3) return true; }
  return false;
}
function construirBase(p) {
  const yo = S.jugador?.pais, [u, v] = toUV(p), t = idAt(u, v), terr = byId.get(t.o), coste = BASE.precio_musd * 1e6;
  if (t.z !== 3 || terr?.jug !== yo || terr._jug0 === yo || !S.conquistas?.[terr._jug0]) { aviso('La base tiene que estar en tierra, dentro de un país que hayas conquistado', 'malo'); return; }
  if ((S.bases || []).some(b => angKm(V3(b.pos), p) < BASE.separacion_km)) { aviso(`Ya tienes una base a menos de ${BASE.separacion_km} km`, 'malo'); return; }
  if (coste > (S.fondos || 0)) { aviso(`Fondos insuficientes: una base cuesta ${musd(coste)}`, 'malo'); return; }
  S.fondos -= coste;
  const L = S.bases ??= [], lugar = nombreLugar(p).replace(/ \(.*/, ''), n = L.filter(b => b.lugar === lugar).length;
  L.push({ id: 'b' + (Math.max(0, ...L.map(b => +b.id.slice(1))) + 1), lugar, nombre: `Base de ${lugar}${n ? ' ' + (n + 1) : ''}`, u, v, pos: A3(p), pais: terr._jug0, mar: cercaDelMar(p, BASE.mar_km), ini: ahora(), lista: ahora() + BASE.construccion_h * 36e5, ok: false });
  apuntar(false); dirty = true;
  aviso(`Construyendo ${L[L.length - 1].nombre}: lista en ${dur(BASE.construccion_h)}`, 'bueno'); select(S.sel, false); snap();
}
function tickBases(t) {
  for (const b of S.bases || []) if (!b.ok && b.lista <= t) {
    b.ok = true; descubre(V3(b.pos), 100); dirty = true; aviso(`${b.nombre} terminada: ya puede guardar y crear unidades`, 'bueno');
    if (!$('tienda').hidden) pintaTienda(); if (instId === b.id) pintaInst(); snap();
  }
}
// Centrales eléctricas del jugador: se compran en la tienda y se elige el sitio en el mapa, en tierra propia o conquistada.
// S.centrales = [{ t: tipo, mw, u, v, pos, pais, terr, nombre, ini, lista, ok }]. La número j es PLANTS[N_PLANTS + j], con su
// id 'e' + índice, y a partir de ahí es una central más (potencia, presupuesto, soberanía, daños): por eso la lista no se
// reordena ni se acorta durante la partida. En obras no es de nadie (sob = null): ni cuenta ni se puede atacar
const CEN = COMB.centrales;
const miCentral = id => (id?.[0] === 'e' && S.centrales?.[+id.slice(1) - N_PLANTS]) || null;
function altaCentral(c, j) {
  const p = { x: c.u, y: c.v, nombre: c.nombre, tipo: c.t, mw: c.mw, pais: c.terr, anio: c.ok ? anioDe(c.lista) : null, sob: c.ok ? c.pais : null, _sob0: c.ok ? c.pais : null };
  PLANTS[N_PLANTS + j] = p; ID_DE.set(p, 'e' + (N_PLANTS + j));
}
function capaCentrales() {   // las terminadas se ven siempre, aunque la capa de centrales esté apagada
  for (const k of Object.keys(LAYER)) if (k.startsWith('enN')) { const o = LAYER[k]; scene.remove(o); o.geometry.dispose(); o.material.dispose(); delete LAYER[k]; }
  for (let t = 0; t < EN_TIPOS.length; t++) {
    const L = PLANTS.slice(N_PLANTS).filter(p => p.tipo === t && p._sob0); if (!L.length) continue;
    const o = LAYER['enN' + t] = capaEnergia(L, t, 34, () => S.zoom >= 1.4 && S.foco !== 'militar'); o.visible = o.userData.on();
  }
  dirty = true;
}
function reponCentrales() {   // al cargar o empezar una partida: fuera las de la anterior, dentro las de esta
  for (const p of PLANTS.splice(N_PLANTS)) ID_DE.delete(p);
  (S.centrales ??= []).forEach(altaCentral);
  INST_POS = null; INST_MAX = null; INST_V++; mwCache.clear(); capaCentrales();
}
function empiezaCentral(i) {
  const T = CEN.tipos[i], yo = S.jugador?.pais; if (!T || !yo) return;
  if (T.precio_musd * 1e6 > (S.fondos || 0)) { aviso(`Fondos insuficientes: necesitas ${musd(T.precio_musd * 1e6)}`, 'malo'); return; }
  SEL.clear(); pintaOrdenes(); CONSTR = { central: i }; apuntar('construir');
  const uv = pickUV(innerWidth / 2, innerHeight / 2); if (S.zoom >= 3 && uv && byId.get(idAt(...uv).o)?.jug === yo) return;   // ya estás mirando tu territorio de cerca: el mapa no se mueve
  const c = CIU.ciudades.find(c => c[4] && byId.get(terrCiudad(c))?.jug === yo), f = mainFeat(yo);
  if (c) verEn(...uvToLonLat(c[0], c[1]), 5); else if (f?.caja) focusBox(f.caja);
}
function construirCentral(p) {
  const i = CONSTR.central, T = CEN.tipos[i], yo = S.jugador?.pais, [u, v] = toUV(p), z = idAt(u, v), terr = byId.get(z.o), coste = T.precio_musd * 1e6;
  if (z.z !== 3 || terr?.jug !== yo) { aviso('La central tiene que estar en tierra, en tu país o en uno que hayas conquistado', 'malo'); return; }
  if ((S.centrales || []).some(c => angKm(V3(c.pos), p) < CEN.separacion_km)) { aviso(`Ya has construido una central a menos de ${CEN.separacion_km} km: elige otro punto`, 'malo'); return; }
  if (coste > (S.fondos || 0)) { aviso(`Fondos insuficientes: necesitas ${musd(coste)}`, 'malo'); return; }
  S.fondos -= coste;
  const L = S.centrales ??= [], t = ahora(), c = { t: T.tipo, mw: T.mw, u, v, pos: A3(p), pais: terr._jug0 || terr.jug, terr: z.o, nombre: nombreLugar(p).replace(/ \(.*/, ''), ini: t, lista: t + T.construccion_h * 36e5, ok: false };
  L.push(c); altaCentral(c, L.length - 1); apuntar(false); dirty = true;
  aviso(`${EN_NOM[c.t]} en obras en ${c.nombre}: lista en ${dur(T.construccion_h)}`, 'bueno', c.pos);
  if (!$('tienda').hidden) pintaTienda(); pintaEnCamino(); snap();
}
function tickCentrales(t) {
  let hay = false;
  (S.centrales || []).forEach((c, j) => {
    if (c.ok || c.lista > t) return;
    const id = 'e' + (N_PLANTS + j); c.ok = hay = true; altaCentral(c, j); PLANTS[N_PLANTS + j].sob = duenoDe(c.pais);
    INST_POS?.push([id, V3(c.pos).normalize()]);
    const txt = `${EN_NOM[c.t]} de ${c.nombre} terminad${c.t === 5 ? 'o' : 'a'}: +${fmtMW(c.mw)}, ${musd(c.mw * ECO.usd_por_mw)} más al año`;
    aviso(txt, 'bueno', c.pos); sfx('entrega', { txt, donde: { pos: c.pos } }); if (instId === id) pintaInst();
  });
  if (!hay) return;
  INST_MAX = null; INST_V++; mwCache.clear(); capaCentrales(); if (!$('tienda').hidden) pintaTienda(); snap();
}
const poolB = [];
function pintaBases(W, H, cam) {   // bases y centrales en obras: icono como un alfiler
  let n = 0;
  const obras = (S.centrales || []).map((c, j) => ({ ...c, id: 'e' + (N_PLANTS + j), ico: enIco(c.t) })).filter(c => !c.ok);
  for (const b of [...(S.bases || []), ...obras]) {
    const w = V3(b.pos).multiplyScalar(R + .3); if (w.x * cam.x + w.y * cam.y + w.z * cam.z < .15 * R) continue;
    let el = poolB[n]; if (!el) { el = poolB[n] = document.createElement('div'); el.className = 'mibase'; el.innerHTML = '<img alt=""><i class="hpb med"><s></s></i>'; unidadesEl.appendChild(el); }
    n++; const v = w.project(camera), ico = b.ico || M + '36_cuartel_general.svg'; if (el._ico !== ico) el.firstChild.src = el._ico = ico; el._id = b.id; el.classList.toggle('obra', !b.ok);
    el.lastChild.style.display = b.ok ? 'none' : ''; el.lastChild.firstChild.style.width = Math.max(0, Math.min(100, (ahora() - b.ini) / (b.lista - b.ini) * 100)) + '%';
    el.style.left = (v.x + 1) / 2 * W + 'px'; el.style.top = (1 - v.y) / 2 * H + 'px'; el.style.display = '';
  }
  for (; n < poolB.length; n++) poolB[n].style.display = 'none';
}
function baseEn(cx, cy) {   // el icono se dibuja como un alfiler, por encima de su punto
  for (const el of poolB) if (el.style.display !== 'none' && Math.hypot(parseFloat(el.style.left) - cx, parseFloat(el.style.top) - 58 - cy) < 22) return el._id;
  return null;
}
function basesPanel(n) {
  const yo = S.jugador?.pais; if (!yo) return '';
  const P = Object.keys(S.conquistas || {}).filter(p => S.conquistas[p] && duenoDe(p) === yo && (n.id === yo || n.id === p)); if (!P.length) return '';
  return `<h3>${n.id === yo ? 'Países conquistados' : 'Bases militares'}</h3>${P.map(p => {
    const L = (S.bases || []).filter(b => b.pais === p);
    return `<div class="bm"><b>${bandera(p)} ${esc(SOB.get(p).nombre)}</b>${L.map(b => `<button class="sec" data-verbase="${b.id}">${esc(b.nombre)}${b.ok ? '' : ' · en obras'}</button>`).join('')}
      <button class="pri" data-nuevabase="${p}">Crear base militar · ${musd(BASE.precio_musd * 1e6)}</button></div>`; }).join('')}`;
}

let SEL = new Set(), apuntando = false;
function ejercito() {
  const n = S.jugador && SOB.get(S.jugador.pais); if (!n) return null;
  if (S.ejercito?.pais !== n.id) {
    let id = 0;
    S.ejercito = { pais: n.id, sig: 0, g: despliegue(n).map(d => { const p = A3(d.w.clone().normalize()); return { id: ++id, k: d.k, n: d.n, hp: d.n * CU[d.k].vida, base: p, lugar: d.lugar, pos: [...p], estado: 'base', obj: null, objNom: '', radio: 100, nMax: d.n }; }) };
  }
  S.ejercito.sig ||= Math.max(0, ...S.ejercito.g.map(g => g.id));
  S.ejercito.max ??= S.ejercito.g.reduce((s, g) => s + (g.nMax ?? g.n) * CU[g.k].vida, 0);   // vida de tus fuerzas al 100 %
  for (const g of S.ejercito.g) { g.nMax ??= g.n; if (CU[g.k].municion) g.mun ??= g.n * CU[g.k].municion; }
  return S.ejercito;
}
// Guarniciones enemigas: el mismo despliegue que el tuyo, invisibles (niebla de guerra); se crean al atacar un país
const idEne = () => (S.sigE = (S.sigE || 0) + 1);   // cada guarnición o refuerzo tiene su número: así se puede fijar como blanco
function guarnicion(pais) {
  S.enemigos ??= {};
  if (!S.enemigos[pais]) {
    const n = SOB.get(pais);
    S.enemigos[pais] = n ? despliegue(n).filter(d => CU[d.k].ataque > 0).map(d => ({ pais, k: d.k, n: d.n, nMax: d.n, hp: d.n * CU[d.k].vida, pos: A3(d.w.clone().normalize()), lugar: d.lugar })) : [];
    (S.milMax ??= {})[pais] = S.enemigos[pais].reduce((s, e) => s + e.hp, 0);
  }
  const L = S.enemigos[pais];
  if (L.length && !L[0].pais) for (const e of L) e.pais = pais;   // partidas guardadas antes de anotar el país
  if (L.length && !L[0].id) for (const e of L) e.id ??= idEne();   // recién desplegada, o guardada antes de numerarlas
  return L;
}
// --- Respuesta enemiga: los países atacados envían refuerzos ---
// Al atacar un país (sus tropas o sus instalaciones), este manda contra la batalla parte de las guarniciones cercanas
// que pueden dañar a lo que le ataca: llegan en un tiempo razonable (aviones hasta 3 h y 1500 km; tropas y tanques por
// carretera, hasta 24 h y 300 km; barcos, hasta 24 h y 800 km) y cada guarnición se queda con el 40 % para defenderse.
// Envía como mucho el doble de la vida de tu fuerza; cada REACCION_H horas de juego vuelve a valorar si hacen falta más.
// Los refuerzos se paran a tiro de tus unidades y, si te vas, vuelven a su base tras PACIENCIA_H horas sin verte.
const REFUERZO = { aire: { km: 1500, h: 3 }, tierra: { km: 300, h: 24 }, mar: { km: 800, h: 24 } };
const REACCION_H = 6, PACIENCIA_H = 6, ENVIA = .6;
const enMarchaE = e => e.estado === 'mov' || e.estado === 'combate';
// opts: inicial (guerra real ya en curso al empezar la partida), porEllos (te la declara el otro), cascada (entra en
// guerra por su defensa mutua). Solo las guerras que empiezas tú tienen repercusiones en el resto del mundo.
function guerra(pais, opts = {}) {
  S.guerra ??= {};
  if (!S.guerra[pais]) {
    if (S.energia?.[pais]) { const v = vendida(pais); aviso(`La guerra corta la energía entre ${SOB.get(S.jugador.pais).nombre} y ${SOB.get(pais)?.nombre} (${fmtMW(Math.abs(S.energia[pais]))})${v ? `: dejas de cobrar ${musd(v * S.ventaE[pais])} al año` : ''}`, 'malo'); cortaEnergia(pais); }
    S.guerra[pais] = { desde: ahora(), ult: -Infinity, ...(opts.inicial ? { inicial: true } : {}), ...(opts.por ? { por: opts.por } : {}) };
    if (S.jugador) {   // atacar a un país en paz empeora la relación; a un aliado o en alto el fuego, mucho más
      const d = diplo(pais), antes = d.estado, traicion = antes === 'alianza' || antes === 'alto';
      if (!opts.inicial && antes !== 'guerra') d.rel = Math.max(-100, d.rel - (traicion ? 60 : 30));
      d.estado = 'guerra';
      if (traicion && !opts.porEllos) aviso(`Has roto ${antes === 'alianza' ? 'tu alianza' : 'el alto el fuego'} con ${SOB.get(pais)?.nombre}`, 'malo');
      if (!opts.inicial && !opts.cascada) hecho(pais, opts.porEllos ? 'guerra_ellos' : traicion ? (antes === 'alianza' ? 'traicion_alianza' : 'traicion_alto') : 'ataque');
      if (!opts.inicial && !opts.porEllos && !opts.cascada && d.promesa) {   // habías prometido no atacarle
        d.promesa = false; d.traicion = true; d.rel = Math.max(-100, d.rel - 25); hecho(pais, 'promesa_rota');
        aviso(`Has roto tu promesa de no agresión con ${SOB.get(pais)?.nombre}`, 'malo');
      }
      if (!opts.inicial && !opts.porEllos && !opts.cascada) repercusiones(pais);
    }
  }
  return S.guerra[pais];
}
// Repercusiones de atacar a un país: sus socios con defensa mutua automática (OTAN, OTSC…) entran en guerra contigo,
// salvo que tú también seas miembro (entonces te condenan con dureza); los de asistencia o consulta, sus aliados y
// los que comparten su bando en un conflicto empeoran su relación contigo; sus rivales la mejoran.
function repercusiones(pais) {
  const yo = S.jugador.pais, N = SOB.get(pais).nombre, entran = [], condenan = new Set(), aplauden = new Set();
  const toca = (x, dr) => { if (x === yo || x === pais || !SOB.has(x) || S.conquistas?.[x]) return false; const d = diplo(x); d.rel = Math.max(-100, Math.min(100, d.rel + dr)); return true; };
  for (const o of ORGS) {
    if (!o.miembros?.includes(pais) || o.tipo === 'organizacion_global') continue;
    const yoDentro = o.miembros.includes(yo);
    for (const x of o.miembros) {
      if (o.defensa_mutua === 'automatica' && !yoDentro) { if (toca(x, -50) && !S.guerra?.[x] && estadoDiplo(x) !== 'alianza') { diplo(x).estado = 'guerra'; guerra(x, { cascada: true, por: pais }); entran.push(x); } }
      else if (o.defensa_mutua === 'automatica' || o.defensa_mutua === 'asistencia') { if (toca(x, yoDentro ? -40 : -25)) condenan.add(x); }
      else if (o.defensa_mutua === 'consulta') { if (toca(x, -10)) condenan.add(x); }
    }
  }
  const P = MOTOR.perfil(pais);
  for (const x of P.ali) if (!entran.includes(x) && toca(x, -15)) condenan.add(x);
  for (const x of P.riv) if (toca(x, 10)) aplauden.add(x);
  for (const c of MOTOR.conflictosDe(pais)) {
    const b = MOTOR.bando(MOTOR.lado(c, pais));
    for (const x of [...c.partes[b], ...(c.apoyos?.[b] || [])]) if (!entran.includes(x) && toca(x, -10)) condenan.add(x);
    for (const x of [...c.partes[1 - b], ...(c.apoyos?.[1 - b] || [])]) if (toca(x, 8)) aplauden.add(x);
  }
  const lista = L => { const n = [...L].map(x => SOB.get(x).nombre); return n.length > 4 ? `${n.slice(0, 4).join(', ')} y ${n.length - 4} más` : n.join(', '); };
  if (entran.length) aviso(`Por su defensa mutua entran en guerra contigo: ${lista(entran)}`, 'malo');
  for (const x of entran) aplauden.delete(x), condenan.delete(x);
  for (const x of entran) hecho(x, 'defensa', pais);
  for (const x of condenan) hecho(x, 'condena', pais);
  for (const x of aplauden) hecho(x, 'aplauso', pais);
  if (condenan.size) aviso(`Condenan tu ataque a ${N}: ${lista(condenan)}`, 'malo');
  reacciones(pais, entran);
  if (aplauden.size) aviso(`Ven con buenos ojos tu ataque a ${N}: ${lista(aplauden)}`, 'bueno');
}
// Reacción de los aliados del país atacado: te escriben por el chat diplomático y sale un panel con las principales.
// Los belicosos amenazan (ultimátum: si en ULTIMATUM_H no paras, entran en guerra o rompen contigo, según su carácter y su
// fuerza); los pacificadores ofrecen mediar (un alto el fuego inmediato). Los que entran en guerra por su tratado, lo dicen.
const ULTIMATUM_H = 48, MAX_REAC = 8;
const REAC = {
  guerra: ['Atacar a {a} es atacarnos a todos. {x} cumple sus compromisos de defensa: desde hoy estamos en guerra con {yo}.', '{x} no abandona a sus aliados. Ha elegido usted la guerra, comandante, y la tendrá.', 'Nuestro tratado con {a} no es papel mojado. Las fuerzas de {x} ya tienen órdenes.'],
  ultimatum: ['{a} no está solo. Detenga el ataque en 48 horas o {x} actuará en consecuencia.', 'Esto es un ultimátum: retire sus tropas de {a}. {x} no se quedará mirando cómo agreden a un aliado.', '{x} considera el ataque a {a} una amenaza directa. Tiene dos días para pararlo; después no habrá más avisos.'],
  mediacion: ['{x} pide el cese inmediato de los combates en {a} y se ofrece a mediar. Todavía se puede parar esto.', 'Somos amigos de {a} y queremos seguir hablando con {yo}. Acepte un alto el fuego y {x} llevará las conversaciones.', 'Cada hora de guerra hará más difícil la paz. {x} propone un alto el fuego entre {yo} y {a}, con nuestra garantía.'],
  gracias: ['{x} celebra que haya detenido el ataque a {a}. Es el camino correcto.'],
  ruptura: ['Le avisamos. {x} da por rotas sus relaciones con {yo} por la agresión a {a}.'],
  cumple: ['El plazo ha terminado. {x} entra en guerra con {yo} en defensa de {a}.'],
};
const REAC_T = { guerra: 'Entra en guerra', ultimatum: 'Beligerante', mediacion: 'Pacificador' };
function mensajeDe(x, tono, a) {
  const L = REAC[tono], i = [...x].reduce((s, c) => s + c.charCodeAt(0), 0) % L.length, nom = p => SOB.get(p).nombre;
  const txt = L[i].replaceAll('{x}', nom(x)).replaceAll('{a}', nom(a)).replaceAll('{yo}', nom(S.jugador.pais)).replace(/^./, c => c.toUpperCase());
  const d = diplo(x); d.msgs.push({ de: 'ellos', txt, t: ahora() }); while (d.msgs.length > 60) d.msgs.shift();
  d.nuevo = (d.nuevo || 0) + 1; pintaNuevos(); sfx('diplo', { txt: `${nom(x)} te escribe`, donde: { pais: x } }); if (!$('diplo').hidden && !diploOcupado) pintaDiplo();
  LOG.unshift({ t: ahora(), txt: `${nom(x)}: ${txt}`, tipo: tono === 'mediacion' || tono === 'gracias' ? 'bueno' : 'malo', cat: 'diplomacia', pais: x }); logNuevos++; pintaRegBtn();
  return txt;
}
function aliadosDe(pais) {   // país → fuerza del vínculo (3 defensa automática, 2 asistencia o aliado declarado)
  const V = new Map(), pon = (x, v) => { if (x !== pais && SOB.has(x)) V.set(x, Math.max(v, V.get(x) || 0)); };
  for (const o of ORGS) if (o.miembros?.includes(pais) && (o.defensa_mutua === 'automatica' || o.defensa_mutua === 'asistencia')) for (const x of o.miembros) pon(x, o.defensa_mutua === 'automatica' ? 3 : 2);
  for (const x of MOTOR.perfil(pais).ali) pon(x, 2);
  for (const x of SOB.keys()) if (MOTOR.perfil(x).ali.includes(pais)) pon(x, 2);
  return V;
}
function reacciones(pais, entran) {
  const G = S.guerra[pais], yo = S.jugador.pais; if (!G || G.reac) return; G.reac = true;
  const pYo = power(SOB.get(yo)), L = [];
  for (const [x, v] of aliadosDe(pais)) {
    if (x === yo || S.conquistas?.[x] || (S.guerra[x] && !entran.includes(x))) continue;
    const P = MOTOR.perfil(x), d = diplo(x), px = power(SOB.get(x));
    const dureza = P.beli * 60 + P.orgullo * 15 + v * 10 - d.rel * .35 + (px - pYo) * .5 - (P.neutral ? 40 : 0) - (d.estado === 'alianza' || orgsComunes(yo, x).some(o => o.defensa_mutua === 'automatica') ? 40 : 0);
    L.push({ x, tono: entran.includes(x) ? 'guerra' : dureza >= 38 ? 'ultimatum' : 'mediacion', peso: px + v * 12 + (entran.includes(x) ? 60 : 0) });
  }
  L.sort((a, b) => b.peso - a.peso);
  // Hablan los de más peso; si los hay, al menos dos de cada postura
  const T = L.slice(0, MAX_REAC); for (const tono of ['ultimatum', 'mediacion']) for (const r of L.filter(r => r.tono === tono).slice(0, 2)) if (!T.includes(r)) T.push(r);
  if (!T.length) return;
  for (const r of T) { r.txt = mensajeDe(r.x, r.tono, pais); if (r.tono === 'ultimatum') (S.ultimatos ??= []).push({ x: r.x, a: pais, vence: ahora() + ULTIMATUM_H * 36e5 }); }
  pintaReacciones(pais, T); snap();
}
function pintaReacciones(a, T) {
  const el = $('reaccion'), orden = ['guerra', 'ultimatum', 'mediacion'], ve = orden.flatMap(t => T.filter(r => r.tono === t).slice(0, 2)).slice(0, MOVIL.matches ? 2 : 6);
  clearTimeout(pintaReacciones.t); pintaReacciones.t = setTimeout(() => el.classList.add('plegado'), MOVIL.matches ? 6000 : 15000);   // a los 15 s se pliega
  el.classList.remove('plegado');
  el.innerHTML = `${CERRAR}<div class="rd-cab" data-plegar title="Pulsa para plegar o desplegar"><span class="rd-fl">${bandera(a)}</span><div><b>Reacciones a tu ataque a ${esc(SOB.get(a).nombre)}</b><span>${T.length} ${T.length === 1 ? 'aliado suyo te escribe' : 'aliados suyos te escriben'}</span></div></div>
    <ul>${ve.map(r => `<li class="t-${r.tono}"><span class="fl">${bandera(r.x)}</span><div><b>${esc(SOB.get(r.x).nombre)} <i>${REAC_T[r.tono]}</i></b><p>${esc(r.txt)}</p>
      <div class="acc">${r.tono === 'guerra' ? '' : `<button class="pri" data-alto="${r.x}">${r.tono === 'ultimatum' ? 'Detener el ataque' : 'Aceptar la mediación'}</button>`}<button class="sec" data-hablar="${r.x}">Responder</button></div></div></li>`).join('')}</ul>`;
  el.dataset.a = a; el.hidden = false;
}
// Parar el ataque por la mediación o el ultimátum de x: alto el fuego con el atacado y con quienes entraron por defenderlo
function pararAtaque(a, x) {
  $('reaccion').hidden = true;
  if (!S.guerra?.[a] || rendido(a)) { aviso('Esa guerra ya ha terminado'); return; }
  for (const p of [a, ...Object.keys(S.guerra).filter(p => S.guerra[p].por === a && !rendido(p))]) { terminaGuerra(p); diplo(p).estado = 'alto'; hecho(p, 'alto'); }
  const d = diplo(x); d.rel = Math.min(100, d.rel + 12);
  aviso(`Alto el fuego con ${SOB.get(a).nombre}, con la mediación de ${SOB.get(x).nombre}`, 'bueno');
  vigilaUltimatos(); dirty = true; if (S.sel) select(S.sel, false); if (!$('diplo').hidden) pintaDiplo(); snap();
}
function vigilaUltimatos() {
  if (!S.ultimatos?.length) return;
  const t = ahora(), quedan = [];
  for (const u of S.ultimatos) {
    const d = diplo(u.x), sigue = !!S.guerra?.[u.a] || S.conquistas?.[u.a];
    if (S.conquistas?.[u.x] || S.guerra?.[u.x]) continue;
    if (!sigue) { d.rel = Math.min(100, d.rel + 8); mensajeDe(u.x, 'gracias', u.a); continue; }
    if (u.vence > t) { quedan.push(u); continue; }
    // entran en guerra los belicosos y fuertes; con buena relación contigo, solo rompen
    const P = MOTOR.perfil(u.x), n = SOB.get(u.x).nombre;
    if (P.beli * 1.2 + P.orgullo * .2 + power(SOB.get(u.x)) / Math.max(1, power(SOB.get(S.jugador.pais))) * .5 - Math.max(0, d.rel) / 60 >= .85) { d.estado = 'guerra'; guerra(u.x, { porEllos: true }); mensajeDe(u.x, 'cumple', u.a); aviso(`${n} cumple su ultimátum y te declara la guerra`, 'malo'); }
    else { d.rel = Math.max(-100, d.rel - 25); if (d.estado === 'alianza') { d.estado = 'paz'; hecho(u.x, 'ruptura_ellos'); } mensajeDe(u.x, 'ruptura', u.a); aviso(`${n} rompe relaciones contigo por el ataque a ${SOB.get(u.a).nombre}`, 'malo'); }
  }
  if (quedan.length !== S.ultimatos.length) { S.ultimatos = quedan; snap(); }
}
function pintaRegBtn() { const b = $('regBtn'); logNuevos ? b.dataset.n = logNuevos > 99 ? '99+' : logNuevos : delete b.dataset.n; }
const fechaCorta = t => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
function pintaRegistro() {
  const L = LOG.filter(l => LOG_F === 'todo' || l.cat === LOG_F);
  $('registro').innerHTML = `${CERRAR}<h2>Registro de sucesos</h2>
    <div class="rg-f">${['todo', ...Object.keys(CAT)].map(c => `<button class="chip" data-f="${c}" aria-pressed="${LOG_F === c}">${c === 'todo' ? 'Todo' : CAT[c]} <em>${c === 'todo' ? LOG.length : LOG.filter(l => l.cat === c).length}</em></button>`).join('')}</div>
    <ol class="rg-l">${L.slice(0, 200).map((l, i) => `<li class="${l.tipo} c-${l.cat}" ${l.pos || l.pais ? `data-i="${LOG.indexOf(l)}" title="Pulsa para verlo en el mapa"` : ''}><span>${fechaCorta(l.t)}</span><p>${esc(l.txt)}</p>${l.pos || l.pais ? '<i>›</i>' : ''}</li>`).join('') || '<p class="note">Nada todavía.</p>'}</ol>`;
}
$('registro').addEventListener('click', e => {
  if (e.target.closest('.cerrar')) { $('registro').hidden = true; return; }
  const f = e.target.closest('[data-f]'); if (f) { LOG_F = f.dataset.f; pintaRegistro(); return; }
  const li = e.target.closest('[data-i]'); if (!li) return; const l = LOG[+li.dataset.i];
  if (l.pais) select(l.pais, true); else { const [lo, la] = uvToLonLat(...toUV(V3(l.pos))); animateTo({ lon: lo, lat: la, zoom: Math.max(8, S.zoom) }); }
});
$('regBtn').onclick = () => { const el = $('registro'); el.hidden = !el.hidden; if (!el.hidden) { logNuevos = 0; pintaRegBtn(); pintaRegistro(); } };
// Sonido sintetizado (sin archivos): disparos, explosiones, avisos. Se activa tras el primer clic, como exigen los navegadores
// Música de fondo (web/musica/tema.mp3, generada con Magnific): arranca con el primer toque o clic, como exige el navegador,
// en bucle y con fundido; se silencia con el botón de la barra o en «Mapa» y la preferencia se guarda en este navegador
const MUSICA = new Audio(`musica/tema.mp3?${V}`); MUSICA.loop = true; MUSICA.preload = 'none'; MUSICA.volume = 0;
const MUS_VOL = .32;
let musicaOn = (() => { try { return localStorage.getItem('gw.musica') !== 'no'; } catch { return true; } })(), musicaFundido = null;
function fundeMusica(a) {
  clearInterval(musicaFundido);
  if (a > 0 && MUSICA.paused) MUSICA.play().catch(() => {});
  musicaFundido = setInterval(() => {
    const v = MUSICA.volume + (a > MUSICA.volume ? .02 : -.03); MUSICA.volume = Math.max(0, Math.min(1, a > MUSICA.volume ? Math.min(v, a) : Math.max(v, a)));
    if (Math.abs(MUSICA.volume - a) < .005) { clearInterval(musicaFundido); if (a === 0) MUSICA.pause(); }
  }, 60);
}
function pintaMusica() {
  const b = $('musicaBtn'); if (b) { b.classList.toggle('off', !musicaOn); b.title = musicaOn ? 'Silenciar la música' : 'Activar la música'; b.setAttribute('aria-pressed', musicaOn); }
  const c = $('cMus'); if (c) c.checked = musicaOn;
}
function musica(on = !musicaOn) {
  musicaOn = on; try { localStorage.setItem('gw.musica', on ? 'si' : 'no'); } catch {}
  fundeMusica(on && !document.hidden ? MUS_VOL : 0); pintaMusica();
}
addEventListener('pointerdown', () => { if (musicaOn && MUSICA.paused) fundeMusica(MUS_VOL); }, { capture: true });
document.addEventListener('visibilitychange', () => { if (musicaOn) fundeMusica(document.hidden ? 0 : MUS_VOL); });
document.addEventListener('click', e => { if (e.target.closest('#musicaBtn')) musica(); });
document.addEventListener('change', e => { if (e.target.id === 'cMus') musica(e.target.checked); });
let AC = null; const sfxT = {};
addEventListener('pointerdown', () => { if (!AC && window.AudioContext) AC = new AudioContext(); else AC?.resume?.(); }, { capture: true });
// Aviso visual de cada sonido: un cartel arriba (icono, qué pasa y, si tiene lugar, «Ver») y un destello del color del
// suceso en el borde de la pantalla. Sale aunque el sonido esté apagado: así siempre se sabe qué ha pasado
const SEN = { alarma: ['⚠️', '#ff453a'], nuclear: ['☢️', '#ffd60a'], diplo: ['✉️', '#0a84ff'], entrega: ['📦', '#30d158'], defensa: ['🛡️', '#30d158'], combate: ['💥', '#ff9f0a'], victoria: ['🏆', '#ffd60a'] };
function senal(tipo, txt, donde) {
  const [ic, col] = SEN[tipo] || SEN.alarma, el = $('senal'), f = $('destello');
  el.style.setProperty('--c', col); f.style.setProperty('--c', col);
  if (MOVIL.matches && tipo === 'combate' && !$('batalla').hidden) { f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); return; }   // en móvil la barra de batalla ya lo cuenta: solo el destello
  el.innerHTML = `<span>${ic}</span><b>${esc(txt)}</b>${donde ? '<i>Ver ›</i>' : ''}<button class="sx" aria-label="Cerrar el aviso">${XS}</button>`; el._donde = donde || null; el.hidden = false; senal.ult = performance.now();
  if (MOVIL.matches && performance.now() - avisoT < 400) avisoUlt?.remove();   // en móvil, un solo cartel por suceso: el aviso que acaba de salir sobra
  for (const x of [el, f]) { x.classList.remove('on'); void x.offsetWidth; x.classList.add('on'); }
  clearTimeout(senal.t); senal.t = setTimeout(() => { el.hidden = true; }, 4500);
}
const XS = '<svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
$('senal').addEventListener('click', e => {
  const d = $('senal')._donde; $('senal').hidden = true; if (!d || e.target.closest('.sx')) return;
  if (d.pais) return select(d.pais, true);
  const [lo, la] = uvToLonLat(...toUV(V3(d.pos || d))); verEn(lo, la, Math.max(7, S.zoom));
});
$('senal').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('senal').click(); } });
// Combate que suena pero no se ve: un cartel lo dice (como mucho cada 12 s)
function fueraDeVista(p) {
  const v = V3(p).normalize(), s = v.clone().multiplyScalar(R + .3).project(camera), x = (s.x + 1) / 2 * innerWidth, y = (1 - s.y) / 2 * innerHeight;
  return v.dot(camera.position.clone().normalize()) < .15 || x < 0 || x > innerWidth || y < 0 || y > innerHeight;
}
let senalComb = -Infinity;
function sfx(tipo, info) {
  if (info) senal(info.tipo || tipo, info.txt, info.donde);
  if (document.hidden) return;
  if (!AC || S.sonido === false) { if (tipo === 'alarma' || tipo === 'nuclear') vibra(tipo === 'alarma' ? [60, 60, 60] : [300, 100, 500]); return; }
  const now = AC.currentTime, min = { disparo: .09, explosion: .12 }[tipo] ?? .4; if (now - (sfxT[tipo] || -9) < min) return; sfxT[tipo] = now;
  const vol = AC.createGain(); vol.connect(AC.destination);
  const ruido = (dur, f0, f1, v) => { const b = AC.createBuffer(1, AC.sampleRate * dur, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = AC.createBufferSource(), fl = AC.createBiquadFilter(); s.buffer = b; fl.type = 'lowpass'; fl.frequency.setValueAtTime(f0, now); fl.frequency.exponentialRampToValueAtTime(f1, now + dur);
    vol.gain.setValueAtTime(v, now); vol.gain.exponentialRampToValueAtTime(.001, now + dur); s.connect(fl).connect(vol); s.start(now); };
  const tono = (fs, dur, v, onda = 'sine') => fs.forEach((f, i) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = onda; o.frequency.value = f; g.gain.setValueAtTime(0, now + i * dur); g.gain.linearRampToValueAtTime(v, now + i * dur + .02); g.gain.exponentialRampToValueAtTime(.001, now + (i + 1) * dur + .1); o.connect(g).connect(vol); vol.gain.value = 1; o.start(now + i * dur); o.stop(now + (i + 1) * dur + .15); });
  if (tipo === 'alarma') vibra([60, 60, 60]); else if (tipo === 'nuclear') vibra([300, 100, 500]); else if (tipo === 'explosion') vibra(25);
  if (tipo === 'disparo') ruido(.12, 2500, 400, .05); else if (tipo === 'explosion') ruido(.7, 900, 60, .16); else if (tipo === 'nuclear') ruido(3.5, 500, 30, .5);
  else if (tipo === 'diplo') tono([660, 880], .14, .07); else if (tipo === 'entrega') tono([880, 1320], .1, .05); else if (tipo === 'alarma') tono([440, 330, 440, 330], .18, .08, 'square');
}
function pintaNuevos() { const n = Object.values(S.diplo || {}).reduce((s, d) => s + (d.nuevo || 0), 0), b = $('diploBtn'); n ? b.dataset.n = n > 99 ? '99+' : n : delete b.dataset.n; }
$('reaccion').addEventListener('click', e => {
  if (e.target.closest('.cerrar')) { $('reaccion').hidden = true; return; }
  if (e.target.closest('[data-plegar]')) { clearTimeout(pintaReacciones.t); $('reaccion').classList.toggle('plegado'); return; }
  const p = e.target.closest('[data-alto]'), h = e.target.closest('[data-hablar]');
  if (p) pararAtaque($('reaccion').dataset.a, p.dataset.alto); else if (h) abreDiplo(h.dataset.hablar);
});
// --- Iniciativa enemiga: los países en guerra contigo también atacan, si su carácter y su fuerza se lo piden ---
// Cada cierto tiempo valoran lanzar una ofensiva contra tu instalación o tu grupo más cercano a sus fuerzas; mandan parte de
// las guarniciones que llegan a tiempo (aire, carretera o mar). Al llegar asaltan durante asalto_h: disparan a tus unidades
// y dañan tus instalaciones. Las potencias nucleares responden a un ataque nuclear con otro.
const IAE = COMB.ia;
function tickIA(t) {
  if (!S.jugador || S.derrota) return; const yo = S.jugador.pais;
  for (const pais in S.guerra || {}) {
    const G = S.guerra[pais]; if (G.rendido || S.conquistas?.[pais] || !SOB.has(pais) || pais === yo) continue;
    const P = MOTOR.perfil(pais);
    G.prox ??= t + IAE.primera_h * 36e5 * (1.6 - P.beli) * (G.inicial ? 3 : 1);
    if (t < G.prox) continue;
    G.prox = t + IAE.cada_h * 36e5 * (1.6 - P.beli);
    const fuerza = power(SOB.get(pais)) / Math.max(1, power(SOB.get(yo)));
    const ganas = P.beli + P.orgullo * .25 + (fuerza - 1) * .3 + (soberania(pais) < .4 ? -.3 : 0) + (soberania(yo) < .6 ? .2 : 0);
    if (ganas >= .38) ofensiva(pais, t, P);
  }
  for (const r of S.represalias || []) if (!r.hecha && r.vence <= t) { r.hecha = true; represalia(r); }
  if (S.represalias?.some(r => r.hecha)) S.represalias = S.represalias.filter(r => !r.hecha);
}
function ofensiva(pais, t, P) {
  const yo = S.jugador.pais, L = guarnicion(pais), E = ejercito();
  const listos = L.filter(e => e.hp > 0 && (!e.estado || e.estado === 'base') && CU[e.k].ataque > 0); if (!listos.length) return;
  const c = listos.reduce((s, e) => s.add(V3(e.pos)), new THREE.Vector3()).normalize();
  // objetivos: tus instalaciones (ciudades, aeropuertos, puertos) y tus grupos quietos; el más cercano a sus fuerzas, con algo de azar entre los tres primeros
  const obj = [...misBases('tierra').slice(0, 40), ...misBases('aire'), ...misBases('mar')].map(b => ({ pos: b.pos, nombre: b.nombre }))
    .concat(E.g.filter(g => g.n > 0 && !enViaje(g)).map(g => ({ pos: g.pos, nombre: g.lugar })))
    .map(o => [angKm(c, V3(o.pos)), o]).sort((a, b) => a[0] - b[0]).slice(0, 3);
  if (!obj.length) return; const [dist, o] = obj[Math.floor(Math.random() * obj.length)], destino = V3(o.pos);
  const lim = { aire: { km: IAE.aire_km, h: 5 }, tierra: { km: IAE.tierra_km, h: 48 }, mar: { km: IAE.mar_km, h: 48 } }; let n = 0, k = 0;
  for (const e of listos) {
    const ce = CU[e.k], md = medio(e.k), km = angKm(V3(e.pos), destino), l = lim[md]; if (km > l.km || km / ce.velocidad_kmh > l.h) continue;
    const r = rutaPara({ k: e.k, pos: e.pos }, A3(destino)); if (!r.ruta) continue;
    const va = Math.max(1, Math.round(e.n * IAE.parte * (.6 + P.beli))); if (va >= e.n && e.n > 3) continue;
    const hp = e.hp * va / e.n; e.base ??= [...e.pos];
    L.push({ id: idEne(), pais, k: e.k, n: va, nMax: va, hp, pos: [...e.pos], base: [...e.base], lugar: e.lugar, estado: 'mov', obj: A3(destino), ruta: r.ruta.map(p => [...p]), sale: t + (ce.preparacion_h || 0) * 36e5, asalto: t });
    e.n -= va; e.hp -= hp; e.nMax = Math.max(e.n, e.nMax - va); n += va; k++;
  }
  if (!n) return;
  aviso(`${SOB.get(pais).nombre} lanza una ofensiva contra ${o.nombre}: ${k} ${k === 1 ? 'grupo' : 'grupos'} en camino`, 'malo', { pos: o.pos });
  sfx('alarma', { txt: `${SOB.get(pais).nombre} ataca ${o.nombre}`, donde: { pos: o.pos } }); snap();
}
// Asaltantes en posición: además de combatir con tus unidades (batalla), dañan tus instalaciones a su alcance
function asaltos(E, t, dias) {
  const yo = S.jugador.pais;
  for (const pais in S.guerra || {}) for (const e of guarnicion(pais)) {
    if (!e.asalto || e.estado !== 'combate' || e.hp <= 0 || rendido(pais)) continue;
    const c = CU[e.k], f = c.contra.inst || 0; if (!f) continue;
    // lo tuyo que tiene a tiro, de cerca a lejos: no cambia mientras no se mueva ni cambien los dueños
    const clave = INST_V + '|' + e.pos.join();
    if (e._tiro?.clave !== clave) { const p = V3(e.pos); e._tiro = { clave, L: instalacionesCerca(p, Math.max(c.alcance_km, 1) + 5, pais).filter(i => i.sob === yo).map(i => [angKm(p, i.pos), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]) }; }
    const blanco = e._tiro.L.find(i => vidaInst(i) > 0);
    if (!blanco) continue;
    const r = S.danos[blanco.id] ??= { hp: blanco.max, max: blanco.max, pos: A3(blanco.pos), nombre: blanco.nombre, tipo: blanco.tipo };
    r.hp -= e.n * (c.dano_inst || c.ataque) * c.disparos_dia * dias * f; r.ult = ahora(); movido = true;
    if (Math.random() < .08) disparo(e.pos, A3(blanco.pos), c, 'inst', true);
    if (r.hp <= 0) { r.hp = 0; aviso(`${SOB.get(pais).nombre} destruye ${blanco.tipo.toLowerCase()} ${blanco.nombre}`, 'malo', { pos: r.pos }, true); }
  }
}
// Represalia nuclear: la potencia atacada (o su aliado nuclear con defensa automática) responde contra tu ciudad más cercana
function represalia(r) {
  const yo = S.jugador.pais, x = SOB.get(r.pais); if (!x || S.conquistas?.[r.pais] || rendido(r.pais)) return;
  const cap = bases(r.pais).personal[0], origen = cap ? toXYZ(cap.u, cap.v).normalize() : V3(guarnicion(r.pais)[0]?.pos || [1, 0, 0]);
  const blanco = misBases('tierra').map(b => [angKm(origen, V3(b.pos)), b]).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!blanco) return;
  const t = ahora(), km = angKm(origen, V3(blanco.pos)), k = 'cabezas_nucleares';
  (S.vuelos ??= []).push({ k, n: 1, de: A3(origen), a: [...blanco.pos], sale: t, llega: t + Math.max(VUELO_MIN_H, km / CU[k].misil.vuelo_kmh) * 36e5, nombre: blanco.nombre, pais: yo, enemigo: r.pais });
  if (!S.guerra?.[r.pais]) { diplo(r.pais).estado = 'guerra'; guerra(r.pais, { porEllos: true }); }
  aviso(`¡${x.nombre} lanza un misil nuclear contra ${blanco.nombre}!`, 'malo', { pos: blanco.pos }); sfx('alarma', { tipo: 'nuclear', txt: `Misil nuclear de ${x.nombre} hacia ${blanco.nombre}`, donde: { pos: blanco.pos } });
}
function refuerzos(pais, hacia, atac) {
  const G = guerra(pais), t = ahora();
  if (G.rendido || t - G.ult < REACCION_H * 36e5) return;
  if (G.inicial && !G.reac) reacciones(pais, []);   // guerra real ya en curso: sus aliados reaccionan cuando atacas de verdad
  G.ult = t;
  const L = guarnicion(pais), clases = new Set(atac.map(g => CU[g.k].clase));
  let falta = 2 * atac.reduce((s, g) => s + g.hp, 0);
  for (const e of L) if (enMarchaE(e) && e.hp > 0) falta -= e.hp;      // lo que ya está en camino o combatiendo cuenta
  if (falta <= 0) return;
  const cand = [];
  for (const e of L) {
    if (e.hp <= 0 || (e.estado && e.estado !== 'base')) continue;
    const c = CU[e.k]; if (![...clases].some(cl => c.contra[cl] > 0)) continue;
    const km = angKm(V3(e.pos), hacia), lim = REFUERZO[medio(e.k)];
    if (km < 3 || km > lim.km) continue;                                   // a menos de 3 km ya está en la batalla
    const h = (c.preparacion_h || 0) + km / c.velocidad_kmh; if (h > lim.h) continue;
    cand.push({ e, h });
  }
  cand.sort((a, b) => a.h - b.h);
  let enviados = 0;
  for (const { e } of cand) {
    if (falta <= 0) break;
    const r = rutaPara({ k: e.k, pos: e.pos }, A3(hacia)); if (!r.ruta) continue;
    const n = Math.max(1, Math.round(e.n * ENVIA)), hp = e.hp * n / e.n;
    e.base ??= [...e.pos];
    const va = { pais, k: e.k, n, nMax: n, hp, pos: [...e.pos], base: [...e.base], lugar: e.lugar, estado: 'mov', obj: A3(hacia), ruta: r.ruta.map(p => [...p]), sale: t + (CU[e.k].preparacion_h || 0) * 36e5 };
    if (n >= e.n) Object.assign(e, va); else { e.n -= n; e.hp -= hp; e.nMax = Math.max(e.n, e.nMax - n); va.id = idEne(); heredaBlanco(e.id, va.id); L.push(va); }
    falta -= hp; enviados += n;
  }
  if (enviados) aviso(`${SOB.get(pais)?.nombre || 'El enemigo'} responde al ataque y moviliza refuerzos`, 'malo');
}
// Movimiento de los refuerzos enemigos: van a la batalla, esperan mientras haya fuerzas tuyas cerca y luego vuelven
function tickEnemigos(E, t, horas) {
  for (const pais in S.guerra || {}) {
    const L = guarnicion(pais); let fusion = false;
    for (const e of L) {
      if (e.hp <= 0 || !e.estado || e.estado === 'base') continue;
      const c = CU[e.k];
      if (e.estado === 'combate') {
        const pe = V3(e.pos), cerca = Math.max(50, c.alcance_km + 20);
        if (E.g.some(g => g.n > 0 && angKm(V3(g.pos), pe) <= cerca) || (e.asalto && t - e.asalto < IAE.asalto_h * 36e5)) e.visto = t;
        else if (t - (e.visto ?? t) > PACIENCIA_H * 36e5) { e.estado = 'regreso'; e.ruta = rutaPara(e, e.base).ruta?.map(p => [...p]) || [[...e.base]]; e.sale = t; }
        continue;
      }
      if (e.sale > t) continue;
      const o = V3(e.estado === 'regreso' ? e.base : e.obj), para = e.estado === 'mov' ? Math.max(1, c.alcance_km * .8) : 0;
      if (!avanza(e, o, para, c.velocidad_kmh * horas)) continue;
      e.ruta = null;
      if (e.estado === 'mov') { e.estado = 'combate'; e.visto = t; }
      else { e.estado = 'base'; e.pos = [...e.base]; fusion = true; }
    }
    if (fusion) { // los que vuelven se reúnen con lo que quedó en su base
      for (const e of L) {
        if (e.estado !== 'base' || e.hp <= 0 || !e.base) continue;
        const o = L.find(x => x !== e && x.hp > 0 && x.k === e.k && (!x.estado || x.estado === 'base') && angKm(V3(x.pos), V3(e.base)) < 1);
        if (o) { o.n += e.n; o.nMax += e.nMax; o.hp += e.hp; e.hp = 0; e.n = 0; heredaBlanco(e.id, o.id); }
      }
      S.enemigos[pais] = L.filter(e => e.hp > 0 || !e.estado);
    }
  }
}
// --- Soberanía, rendición y conquista ---
// La soberanía de un país es el 100 % de sus puntos de vida: sus fuerzas (las que tiene desplegadas) más sus instalaciones
// (ciudades, aeropuertos, puertos y centrales). Cuando otro país le destruye más del 85 % (le queda RINDE o menos), se rinde:
// deja de combatir y de enviar refuerzos, y puede ser conquistado. Al conquistarlo, su territorio pasa a ser del
// conquistador (color, niebla, instalaciones) y sus unidades supervivientes se unen a su ejército con su bandera.
const RINDE = .15;
let INST_MAX = null, vigT = 0;
const rendido = pais => !!pais && !!S.guerra?.[pais]?.rendido;
function instMax(pais) {   // vida máxima de todas las instalaciones de un país (se recalcula al cambiar las fronteras)
  if (!INST_MAX) {
    if (!INST_POS) instalacionesCerca(new THREE.Vector3(0, 1, 0), 0);
    INST_MAX = new Map();
    for (const [id] of INST_POS) { const i = instInfo(id); if (i.sob) INST_MAX.set(i.sob, (INST_MAX.get(i.sob) || 0) + i.max); }
  }
  return INST_MAX.get(pais) || 0;
}
function soberania(pais) {   // 0..1
  let mil = 0, milMax = 0;
  if (pais === S.jugador?.pais) { const E = ejercito(); mil = E.g.reduce((s, g) => s + Math.max(0, g.hp), 0); milMax = E.max; }
  else if (S.enemigos?.[pais]) { const L = S.enemigos[pais]; mil = L.reduce((s, e) => s + Math.max(0, e.hp), 0); milMax = S.milMax?.[pais] ?? L.reduce((s, e) => s + (e.nMax || e.n) * CU[e.k].vida, 0); }
  else return 1;                       // sin tropas desplegadas ni combates: intacto
  const im = instMax(pais); let dan = 0;
  for (const [id, r] of Object.entries(S.danos || {})) { r.sob ??= instInfo(id).sob; if (r.sob === pais) dan += r.max - Math.max(0, r.hp); }
  const max = milMax + im;
  return max > 0 ? Math.max(0, Math.min(1, (mil + im - dan) / max)) : 1;
}
// La ficha del país abierta se redibuja cuando cambia lo que muestra (unidades, soberanía, rendición, conquista)
let firmaInfo = '';
function refrescaInfo() {
  if ($('info').hidden || !S.sel || !S.jugador) return;
  const C = esMio(S.sel) ? cuentas() : null;
  const f = [S.sel, Math.floor(soberania(S.sel) * 1000), C ? Math.floor((S.fondos || 0) / 1e8) : '', !!S.guerra?.[S.sel]?.rendido, S.conquistas?.[S.sel] || '', C ? JSON.stringify(C.hoy) : '', firmaSat(S.sel), (S.bases || []).map(b => b.id + b.ok).join(), (S.centrales || []).filter(c => c.ok).length, JSON.stringify(S.energia || {}), JSON.stringify(S.ventaE || {}), Object.keys(S.conquistas || {}).length, JSON.stringify(progresoObj())].join('|');
  if (f === firmaInfo) return;
  const el = $('info'), y = el.scrollTop, prim = !firmaInfo.startsWith(S.sel + '|');
  firmaInfo = f;
  if (prim) return;                                   // recién abierta: ya está al día
  select(S.sel, false); el.scrollTop = y;
}
function vigilaSoberania() {
  refrescaInfo(); refrescaTienda(); vigilaUltimatos(); pintaEnCamino(); vigilaObjetivos();
  for (const pais in S.guerra || {}) {
    const G = S.guerra[pais];
    if (!G.rendido && soberania(pais) <= RINDE) rendicion(pais);
  }
  if (S.jugador && !S.derrota && S.ejercito && soberania(S.jugador.pais) <= RINDE) derrota();
  const sy = S.jugador && S.ejercito ? soberania(S.jugador.pais) : 1;
  if (sy < .5 && !S.alerta50) { S.alerta50 = true; aviso(`Tu soberanía ha caído al ${fmt(sy * 100)} %: si baja del 15 %, tu país se rinde`, 'malo', { pais: S.jugador.pais }); sfx('alarma', { txt: `Tu soberanía ha caído al ${fmt(sy * 100)} %`, donde: { pais: S.jugador.pais } }); } else if (sy > .6) S.alerta50 = false;
}
function rendicion(pais) {
  const G = guerra(pais), n = SOB.get(pais);
  G.rendido = ahora();
  aviso(`${n.nombre} se rinde`, 'bueno', { pais }); anotaLog(pais, `${n.nombre} se rinde: puedes conquistarlo`);
  avisoRendicion(pais);
  if (S.sel === pais) select(pais, false);
  dirty = true; snap();
}
function avisoRendicion(pais) {
  const n = SOB.get(pais), sb = soberania(pais);
  const el = $('rendicion');
  el.innerHTML = `${CERRAR}<div class="rd-cab"><span class="rd-fl">${bandera(pais)}</span><div><b>${esc(n.nombre)} se rinde</b>
    <span>Has destruido el ${fmt((1 - sb) * 100)} % de su soberanía</span></div></div>
    <p>Puedes conquistarlo: su territorio pasará a ser tuyo y sus fuerzas supervivientes se unirán a tu ejército con tu bandera.</p>
    <div class="acc"><button class="pri" data-conquistar="${pais}">Conquistar ${esc(n.nombre)}</button><button class="sec" data-luego>Más tarde</button></div>`;
  el.hidden = false;
}
// Dueño actual de cada territorio: los conquistados apuntan a su conquistador (y en cadena)
function aplicaConquistas() {
  const C = S.conquistas || {}, due = s => { let d = s, i = 0; while (d && C[d] && i++ < 50) d = C[d]; return d; };
  for (const p of PAISES) { if (!('_jug0' in p)) p._jug0 = p.jug; p.jug = p._jug0 && due(p._jug0); }
  for (const c of PLANTS) { if (!('_sob0' in c)) c._sob0 = c.sob; c.sob = c._sob0 && due(c._sob0); }
  INST_MAX = null; INST_V++; mwCache.clear();
  for (const r of Object.values(S.danos || {})) delete r.sob;
  for (const g of S.ejercito?.g || []) { g._cerca = null; g._sob = null; }
  pintaPaleta(); dirty = true;
}
function conquistar(pais) {
  const yo = S.jugador?.pais, n = SOB.get(pais); if (!yo || !rendido(pais)) return;
  const E = ejercito();
  let un = 0;
  for (const e of S.enemigos?.[pais] || []) {
    if (!(e.hp > 0 && e.n > 0)) continue;
    const c = CU[e.k], base = e.base || e.pos, enBase = angKm(V3(e.pos), V3(base)) < 1;
    E.g.push({ id: ++E.sig, k: e.k, n: e.n, nMax: e.n, hp: e.hp, base: [...base], pos: [...e.pos], lugar: e.lugar, estado: enBase ? 'base' : 'espera', obj: null, objNom: '', radio: 100, mun: c.municion ? e.n * c.municion : undefined });
    E.max += e.n * c.vida; un += e.n;
  }
  delete S.enemigos[pais]; delete S.guerra[pais]; cortaEnergia(pais);
  (S.conquistas ??= {})[pais] = yo;
  aplicaConquistas(); iniciarNiebla();
  if ($('reaccion').dataset.a === pais) $('reaccion').hidden = true;
  $('rendicion').hidden = true; if (BAT.pais === pais) { BAT.pais = null; $('batSobF').hidden = true; }
  aviso(`Has conquistado ${n.nombre}: sumas su presupuesto militar, ${musd(presupuestoPropio(pais))} al año${un ? `: ${fmt(un)} unidades se unen a tu ejército` : ''}`, 'bueno');
  if (!$('batalla').hidden) anotaLog(yo, `Conquista de ${n.nombre}`);
  select(yo, false); pintaOrdenes(); dirty = true; snap();
}
function derrota() {
  S.derrota = true; borraPartida(); if (TJ && !TJ.pausa) pausar(true);
  const el = $('rendicion'), yo = S.jugador.pais;
  el.innerHTML = `<div class="rd-cab"><span class="rd-fl">${bandera(yo)}</span><div><b>${esc(SOB.get(yo).nombre)} se rinde</b>
    <span>Han destruido más del 85 % de tu soberanía</span></div></div>
    <p>Has perdido la guerra. Puedes empezar una partida nueva.</p>
    <div class="acc"><button class="pri" data-nueva>Nueva partida</button></div>`;
  el.hidden = false;
}
$('rendicion').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.conquistar) conquistar(b.dataset.conquistar);
  else if (b.dataset.nueva) { $('rendicion').hidden = true; S.derrota = false; modoPartida('inicio'); }
  else if (b.dataset.luego !== undefined || b.classList.contains('cerrar')) { $('rendicion').hidden = true; if (b.dataset.luego !== undefined && !S.victoria) aviso('Podrás conquistarlo desde su ficha de país'); }
});
// Instalaciones cerca de un punto (para combatir): ciudades, aeropuertos, puertos y centrales que no son tuyas
const NUC = EN_TIPOS.findIndex(t => /nuclear/i.test(t));
// Datos de una instalación por su id: c = ciudad, a = aeropuerto, p = puerto, e = central (+ índice en su lista)
function instInfo(id) {
  const t = id[0], i = +id.slice(1);
  if (t === 'c') {
    const [u, v, nombre, pob, cap] = CIU.ciudades[i], ci = cap ? CI.capital : CI.ciudad;
    return { id, u, v, nombre, sob: byId.get(terrCiudad(CIU.ciudades[i]))?.jug, tipo: cap ? 'Capital' : 'Ciudad', max: Math.max(ci.vida_min, Math.round(pob / 1e6 * ci.vida_por_millon)) };
  }
  if (t === 'a') {
    const a = AIR[i], k = a.militar ? 'base_aerea_militar' : ['aeropuerto_internacional', 'aeropuerto', 'aerodromo'][a.cat];
    return { id, u: a.x, v: a.y, nombre: a.nombre, sob: byId.get(a.pais)?.jug, tipo: a.militar ? 'Base aérea militar' : ['Aeropuerto internacional', 'Aeropuerto', 'Aeródromo'][a.cat], max: CI[k].vida, arma: a.militar ? CI[k] : null };
  }
  if (t === 'p') { const p = PORT[i]; return { id, u: p.x, v: p.y, nombre: p.nombre, sob: byId.get(p.pais)?.jug, tipo: 'Puerto', max: (p.rango <= 5 ? CI.puerto_mayor : CI.puerto_menor).vida }; }
  const c = PLANTS[i], ce = CI.central_electrica;
  return { id, u: c.x, v: c.y, nombre: c.nombre, sob: c.sob, tipo: 'Central ' + EN_TIPOS[c.tipo].toLowerCase(), max: Math.round((ce.vida_base + ce.vida_por_mw * (c.mw || 0)) * (c.tipo === NUC ? ce.nuclear_x : 1)) };
}
const ID_DE = new Map();   // objeto de aeropuerto, puerto o central → id
AIR.forEach((a, i) => ID_DE.set(a, 'a' + i)); PORT.forEach((p, i) => ID_DE.set(p, 'p' + i)); PLANTS.forEach((c, i) => ID_DE.set(c, 'e' + i));
// Núcleos: los que son una ciudad del juego abren su ficha (con su vida); el resto, una ficha informativa («n» + índice)
const NU_DE = new Map(), CIU_EN = new Map(CIU.ciudades.map(([u, v], i) => [u + ',' + v, i]));
NUCLEOS.forEach((n, i) => {
  const p = toXYZ(n.x, n.y).normalize();
  const c = n.clase ? -1 : CIU_EN.get(n.x + ',' + n.y) ?? CIU.ciudades.findIndex(([u, v]) => Math.abs(u - n.x) < .001 && Math.abs(v - n.y) < .001 && angKm(p, toXYZ(u, v).normalize()) < 10);
  const id = c >= 0 ? 'c' + c : 'n' + i; ID_DE.set(n, id); NU_DE.set(id, n);
});
let INST_POS = null;       // posiciones de todas las instalaciones, calculadas la primera vez que hacen falta
// Cuadrícula de CELDA grados con las instalaciones de cada celda: buscar las cercanas a un punto recorría las del mundo entero (miles)
// y en una guerra larga se hacía por cada atacante y fotograma. INST_V cambia con los dueños o la lista: invalida lo que se recuerde
const CELDA = 4, CF = 180 / CELDA, CC = 360 / CELDA; let INST_GR = null, INST_V = 0;
const filaDe = lat => Math.max(0, Math.min(CF - 1, Math.floor((lat + 90) / CELDA))), G_RAD = 180 / Math.PI;
function cuadricula() {
  if (INST_GR?.de === INST_POS && INST_GR.n === INST_POS.length) return INST_GR.C;
  const C = Array.from({ length: CF * CC }, () => []);
  INST_POS.forEach(([, p], i) => C[filaDe(Math.asin(Math.max(-1, Math.min(1, p.y))) * G_RAD) * CC + Math.min(CC - 1, Math.floor((Math.atan2(p.z, p.x) * G_RAD + 180) / CELDA))].push(i));
  INST_GR = { de: INST_POS, n: INST_POS.length, C }; return C;
}
function indicesCerca(c, km) {   // instalaciones de las celdas que toca el círculo, en el orden de la lista
  const C = cuadricula(), a = km / RT * G_RAD + .01, la = Math.asin(Math.max(-1, Math.min(1, c.y))) * G_RAD, lo = Math.atan2(c.z, c.x) * G_RAD + 180, out = [];
  const q = Math.sin(a / G_RAD) / Math.cos(la / G_RAD), polo = a >= 90 || Math.abs(la) + a >= 90 || q >= 1, dl = polo ? 180 : Math.asin(q) * G_RAD + .01;
  const x0 = Math.floor((lo - dl) / CELDA), nx = Math.min(CC, Math.floor((lo + dl) / CELDA) - x0 + 1);
  for (let f = filaDe(la - a); f <= filaDe(la + a); f++) for (let i = 0; i < nx; i++) for (const k of C[f * CC + ((x0 + i) % CC + CC) % CC]) out.push(k);
  return out.sort((x, y) => x - y);
}
function instalacionesCerca(c, km, propio) {
  if (!INST_POS) {
    INST_POS = [];
    CIU.ciudades.forEach(([u, v], i) => INST_POS.push(['c' + i, toXYZ(u, v).normalize()]));
    AIR.forEach((a, i) => INST_POS.push(['a' + i, toXYZ(a.x, a.y).normalize()]));
    PORT.forEach((p, i) => INST_POS.push(['p' + i, toXYZ(p.x, p.y).normalize()]));
    PLANTS.forEach((p, i) => INST_POS.push(['e' + i, toXYZ(p.x, p.y).normalize()]));
  }
  const cmin = Math.cos(km / RT), out = [];
  for (const j of indicesCerca(c, km)) {
    const [id, p] = INST_POS[j]; if (p.dot(c) < cmin) continue;
    const inf = instInfo(id); if (!inf.sob || inf.sob === propio) continue;
    out.push({ ...inf, pos: p });
  }
  return out;
}
const vidaInst = i => S.danos?.[i.id]?.hp ?? i.max;

// --- Niebla de exploración (CPU) ---
let nieblaSucia = false, nieblaSubida = 0;
const descubierto = (u, v) => !shared.nieblaOn.value || NIEBLA[Math.min(NH - 1, Math.floor(v * NH)) * NW + Math.min(NW - 1, Math.floor(u * NW))] > 127;
const VISION = k => CU[k].vision_km || 0;
// Descubre un círculo de «km» alrededor de p (vector unitario), con borde suave; anota los países que toca
function descubre(p, km, guardar = true) {
  if (km <= 0) return;
  const [u0, v0] = toUV(p), a = km / RT, dv = a / Math.PI;
  for (let y = Math.max(0, Math.floor((v0 - dv) * NH)); y <= Math.min(NH - 1, Math.ceil((v0 + dv) * NH)); y++) {
    const lat = (.5 - (y + .5) / NH) * Math.PI, cl = Math.cos(lat), du = cl < .02 ? .5 : Math.min(.5, a / (2 * Math.PI * cl));
    for (let x = Math.floor((u0 - du) * NW); x <= Math.ceil((u0 + du) * NW); x++) {
      const xx = ((x % NW) + NW) % NW, q = toXYZ((xx + .5) / NW, (y + .5) / NH).normalize();
      const d = Math.acos(Math.min(1, q.dot(p))) / a; if (d > 1) continue;
      const val = d < .75 ? 255 : Math.round(255 * (1 - d) / .25), k = y * NW + xx;
      if (val > NIEBLA[k]) NIEBLA[k] = val;
    }
  }
  nieblaSucia = true;
  if (guardar) (S.vistos ??= []).push([...A3(p).map(x => +x.toFixed(5)), km]);
  // los países que entran en vista despliegan su guarnición (invisible salvo que la tengas a la vista)
  const e1 = new THREE.Vector3(0, 1, 0).cross(p).normalize(), e2 = p.clone().cross(e1);
  for (let i = -1; i < 8; i++) {
    const q = i < 0 ? p : p.clone().multiplyScalar(Math.cos(a)).add(e1.clone().multiplyScalar(Math.cos(i * Math.PI / 4) * Math.sin(a))).add(e2.clone().multiplyScalar(Math.sin(i * Math.PI / 4) * Math.sin(a)));
    const sob = byId.get(idAt(...toUV(q)).o)?.jug; if (sob && sob !== S.jugador?.pais) guarnicion(sob);
  }
}
// Descubre países enteros (tierra y aguas)
function descubrePaises(L) {
  const P = new Set(L);
  for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) if (P.has(byId.get(idAt((x + .5) / NW, (y + .5) / NH).o)?.jug)) NIEBLA[y * NW + x] = 255;
  nieblaSucia = true;
}
// Al empezar (o recargar): tu país entero (tierra y aguas) + lo que ya habías descubierto + lo que ven tus unidades
function iniciarNiebla() {
  const sob = S.jugador?.pais; if (!sob) return;
  NIEBLA.fill(0);
  descubrePaises([sob, ...(S.vistosPais || [])]);   // el tuyo y los que ha sobrevolado un satélite
  for (const [x, y, z, km] of S.vistos || []) descubre(new THREE.Vector3(x, y, z), km, false);
  const E = ejercito();
  for (const g of E.g) { descubre(V3(g.pos), VISION(g.k), false); g._mk = [...g.pos]; }
  shared.nieblaOn.value = 1; nieblaTex.needsUpdate = true; dirty = true;
}
// Sube la máscara a la GPU como mucho cada 150 ms
function subeNiebla(now) { if (nieblaSucia && now - nieblaSubida > 150) { nieblaTex.needsUpdate = true; nieblaSucia = false; nieblaSubida = now; dirty = true; } }

// --- Satélites espía ---
// Se lanzan desde la ficha de un país (precio y plazos en combate.json, «satelites»). Mientras uno lo sobrevuela, se ven
// todas sus tropas en directo, sin cantidades (niebla de guerra); sus instalaciones quedan descubiertas para siempre.
// S.sats = [{ id, pais, de: posición de salida, sale, llega, activo }]. Se puede redirigir a otro país.
const SAT = COMB.satelites;
const satDe = pais => (S.sats || []).find(s => s.pais === pais);
const firmaSat = pais => { const s = satDe(pais); return (S.sats || []).map(x => x.id + x.pais + !!x.activo).join() + (s && !s.activo ? '·' + Math.ceil((s.llega - ahora()) / 9e5) : ''); };
// Centro y radio (km) de la zona que recorre el satélite: la media de las ciudades principales del país
const zonaSat = new Map();
function zonaDe(pais) {
  let z = zonaSat.get(pais);
  if (!z) {
    const B = bases(pais), L = [...B.personal, ...B.tierra, ...B.aire].map(b => toXYZ(b.u, b.v).normalize());
    const c = L.reduce((s, p) => s.add(p), new THREE.Vector3()); if (!L.length) c.set(0, 1, 0); c.normalize();
    const n = SOB.get(pais), r = Math.sqrt((n?.area_tierra_km2_oficial || n?.area_tierra_km2_geom || 1e4) / Math.PI);
    zonaSat.set(pais, z = { c, r: Math.max(25, Math.min(1500, r * .6)) });
  }
  return z;
}
function enCamino(s, de, horas) { const t = ahora(); Object.assign(s, { de: A3(de), sale: t, llega: t + horas * 36e5, activo: false }); }
function lanzarSatelite(pais) {
  const yo = S.jugador?.pais, coste = SAT.precio_musd * 1e6; if (!yo || yo === pais || satDe(pais)) return;
  if (coste > (S.fondos || 0)) { aviso(`Fondos insuficientes: necesitas ${musd(coste)} y tienes ${musd(S.fondos || 0)}`, 'malo'); return; }
  S.fondos -= coste;
  const b = bases(yo).personal[0], s = { id: Math.max(0, ...(S.sats ??= []).map(x => x.id)) + 1, pais };
  enCamino(s, b ? toXYZ(b.u, b.v).normalize() : zonaDe(yo).c, SAT.lanzamiento_h); S.sats.push(s);
  aviso(`Satélite lanzado hacia ${SOB.get(pais).nombre}: llega en ${dur(SAT.lanzamiento_h)}`);
  select(S.sel, false); snap();
}
function moverSatelite(id, pais) {
  const s = (S.sats || []).find(x => x.id === id); if (!s?.activo || satDe(pais) || esMio(pais) || !SOB.has(pais)) return;
  const antes = SOB.get(s.pais).nombre, de = zonaDe(s.pais).c;
  s.pais = pais; enCamino(s, de, SAT.redirigir_h); dirty = true;
  aviso(`El satélite deja ${antes} y va hacia ${SOB.get(pais).nombre}: llega en ${dur(SAT.redirigir_h)}`);
  select(S.sel, false); snap();
}
function verDesdeSatelite(pais) {   // encuadra el país y enciende las capas de instalaciones
  Object.assign(S, { air: true, port: true, energy: true, urb: true, ind: true });
  $('cUrb').checked = $('cInd').checked = $('cAir').checked = $('cPort').checked = $('cEn').checked = true; syncLayers();
  const f = mainFeat(pais); if (f?.caja) focusBox(f.caja);
  dirty = true; snap();
}
function tickSatelites(t) {
  for (const s of S.sats || []) {
    if (s.activo || s.llega > t) continue;
    s.activo = true; guarnicion(s.pais);
    if (!(S.vistosPais ??= []).includes(s.pais)) S.vistosPais.push(s.pais);
    descubrePaises([s.pais]); dirty = true;
    aviso(`Satélite sobre ${SOB.get(s.pais).nombre}: sus instalaciones y tropas ya son visibles`, 'bueno');
    if (S.sel === s.pais) select(S.sel, false);
    snap();
  }
}
const poolS = [];
function pintaSatelites() {   // cada fotograma: en camino avanza hacia el país; una vez allí, da vueltas sobre él
  const L = S.jugador ? S.sats || [] : [], t = ahora(), cam = camera.position.clone().normalize();
  L.forEach((s, i) => {
    let el = poolS[i];
    if (!el) { el = poolS[i] = document.createElement('div'); el.className = 'ud sat'; el.innerHTML = `<img alt=""><span class="fl"></span>`; unidadesEl.appendChild(el); }
    ponIcono(el, 'satelites_militares');
    ponBandera(el, S.jugador.pais);
    const z = zonaDe(s.pais), e1 = new THREE.Vector3(0, 1, 0).cross(z.c).normalize(), e2 = z.c.clone().cross(e1);
    const g = t / 36e5 * 2.4 + s.id, a = z.r / RT;   // una vuelta cada ~2,6 h de juego (1 min real); se para en pausa
    let p = z.c.clone().addScaledVector(e1, Math.cos(g) * a).addScaledVector(e2, Math.sin(g) * a).normalize();
    if (!s.activo) {
      const de = V3(s.de), k = Math.max(0, Math.min(1, (t - s.sale) / Math.max(1, s.llega - s.sale))), ang = de.angleTo(p), eje = de.clone().cross(p);
      if (eje.lengthSq() > 1e-12) p = de.applyAxisAngle(eje.normalize(), ang * k);
    }
    const vis = p.dot(cam) > .15, v = p.multiplyScalar(R + .3).project(camera);
    el.style.display = vis ? '' : 'none'; el.classList.toggle('viaje', !s.activo);
    el.style.left = (v.x + 1) / 2 * innerWidth + 'px'; el.style.top = (1 - v.y) / 2 * innerHeight + 'px';
  });
  for (let i = L.length; i < poolS.length; i++) poolS[i].style.display = 'none';
}

// --- Avisos (combates, llegadas, pérdidas) ---
// Registro de sucesos: todo aviso se guarda con su fecha de juego, su categoría y, si la tiene, su posición o su país
const LOG = []; let logNuevos = 0, LOG_F = 'todo';
const CAT = { combate: 'Combate', diplomacia: 'Diplomacia', economia: 'Economía', general: 'General' };
function catDe(txt) {
  if (/declara|ultimátum|ultim[aá]tum|media|alianza|relaciones|condena|buenos ojos|alto el fuego|la paz|te escriben|rinde|promesa/i.test(txt)) return 'diplomacia';
  if (/misil|nuclear|impacto|batalla|ca[ií]d|destruid|hundid|atac|refuerzo|guerra|conquist|munici[oó]n|perdido|bajas|victoria|derrota|retirada/i.test(txt)) return 'combate';
  if (/pedido|entregad|fondos|tienda|sat[eé]lite|base|presupuesto|construy/i.test(txt)) return 'economia';
  return 'general';
}
let avisoUlt = null, avisoT = -1e9;   // el último aviso que salió (en móvil, el cartel de arriba lo sustituye)
// soloRegistro: sucesos menores (instalaciones destruidas, bajas) que van al registro sin cartel en pantalla (Miguel)
function aviso(txt, tipo = '', donde = null, soloRegistro = false) {
  LOG.unshift({ t: ahora(), txt, tipo, cat: catDe(txt), ...(donde?.pais ? { pais: donde.pais } : donde ? { pos: A3(donde.pos || donde) } : {}) }); if (LOG.length > 400) LOG.pop();
  logNuevos++; pintaRegBtn(); if (!$('registro').hidden) pintaRegistro();
  if (tipo === 'malo' && /declara la guerra|entran en guerra|cumple su ultimátum/.test(txt)) sfx('alarma', { txt, donde });   // sin pausa: el tiempo sigue
  if (soloRegistro) return;
  if (MOVIL.matches && (performance.now() - (senal.ult || -1e9) < 400 || /^¡Comienza la batalla/.test(txt))) return;   // en móvil, sin repetir lo que ya cuentan el cartel de arriba o la barra de batalla
  const el = document.createElement('div'); el.className = 'aviso ' + tipo; el.textContent = txt; avisoUlt = el; avisoT = performance.now();
  $('avisos').prepend(el); setTimeout(() => el.classList.add('fuera'), 5500); setTimeout(() => el.remove(), 6200);
  while ($('avisos').children.length > (MOVIL.matches ? 1 : 4)) $('avisos').lastChild.remove();   // en móvil, uno a la vez (todos quedan en el registro)
}
$('avisos').addEventListener('click', e => e.target.closest('.aviso')?.remove());   // en móvil, tocar un aviso lo quita
const perdidas = new Map();
setInterval(() => { // las bajas se agrupan para no saturar; durante una batalla ya salen en su panel
  if (!perdidas.size) return;
  if (!$('batalla').hidden) { perdidas.clear(); return; }
  aviso('Bajas: ' + [...perdidas].map(([k, c]) => `${fmt(c)} ${(c === 1 ? SING[k] : ICO[k].nom).toLowerCase()}`).join(', '), 'malo', null, true);
  perdidas.clear();
}, 3000);

// --- Movimiento y combate: avanzan con el tiempo de juego (nada se mueve en pausa) ---
let tPrev = 0;
// Avanza un grupo (tuyo o enemigo) «paso» km por su ruta hacia o; devuelve true al llegar (o al quedar a «para» km)
function avanza(g, o, para, paso) {
  if (!g.ruta?.length) g.ruta = [A3(o)];
  let p = V3(g.pos), llega = false;
  while (paso > 0 && g.ruta.length) {
    const w = V3(g.ruta[0]), d = angKm(p, w);
    if (d <= paso) { p = w; paso -= d; g.ruta.shift(); }
    else { const eje = p.clone().cross(w).normalize(); if (eje.lengthSq() > 0) p.applyAxisAngle(eje, paso / RT); paso = 0; }
    if (para && angKm(p, o) <= para) { llega = true; break; }
  }
  g.pos = A3(p.normalize()); movido = true;
  return llega || !g.ruta.length;
}
// El que llega a su base se reúne con el resto del grupo que se quedó en ella
function reune(E, g) {
  const otro = E.g.find(o => o !== g && o.n > 0 && o.k === g.k && o.estado === 'base' && angKm(V3(o.base), V3(g.base)) < 1 && angKm(V3(casa(o).pos), V3(casa(g).pos)) < 1);
  if (otro) { otro.n += g.n; otro.nMax += g.nMax; otro.hp += g.hp; if (otro.mun != null) otro.mun += g.mun || 0; g.n = 0; g.hp = 0; g._fusion = true; if (SEL.has(g.id)) SEL.add(otro.id); }
}
function tickEjercito() {
  const E = ejercito(); if (!E || !TJ) return;
  const t = ahora(), dt = tPrev ? t - tPrev : 0; tPrev = t;
  if (dt <= 0) return;
  const horas = dt / 36e5, dias = dt / 864e5;
  ingresos(dt);
  for (const g of E.g) {
    if (g.n <= 0) continue;
    const c = CU[g.k];
    if ((g.estado === 'ruta' || g.estado === 'regreso' || g.estado === 'mov') && !(g.sale > t)) {
      // Avanza por su ruta (carreteras, mar o línea recta) punto a punto
      const o = V3(g.estado === 'regreso' ? g.base : g.obj);
      const para = g.estado === 'ruta' ? Math.max(1, c.alcance_km * .8) : 0;   // al atacar se detiene a tiro del objetivo
      if (avanza(g, o, para, c.velocidad_kmh * horas)) {
        g.ruta = null;
        if (g.estado === 'ruta') { g.estado = 'atacando'; if (!g.blanco?.ya && !g.alerta) aviso(`${ICO[g.k].nom} (${fmt(g.n)}) llegan a su objetivo: ${g.objNom}`, '', g.pos); if (g.blanco) g.blanco.ya = 1; }
        else if (g.alerta === 'vuelve') finAlerta(g);
        else if (g.estado === 'mov') { g.estado = 'espera'; aviso(`${ICO[g.k].nom} (${fmt(g.n)}) en posición en ${g.objNom}`); }
        else {
          g.estado = 'base'; g.pos = [...g.base]; aviso(`${ICO[g.k].nom} (${fmt(g.n)}) ${g.tras ? `en ${g.lugar}, su nueva base` : `${g.origen ? 'en' : 'de vuelta en'} ${g.lugar}`}`); g.tras = false;
          reune(E, g);
        }
      }
    }
  }
  for (const g of E.g) {
    const vk = VISION(g.k); if (!vk || g.n <= 0) continue;
    if (!g._mk || angKm(V3(g.pos), V3(g._mk)) > vk / 3) { descubre(V3(g.pos), vk); g._mk = [...g.pos]; }
  }
  tickEnemigos(E, t, horas); tickSatelites(t); tickBases(t); tickCentrales(t); tickVuelos(t); sigueBlancos(E, t); defiendePais(E, t);
  if (performance.now() - vigT > 1000) { vigT = performance.now(); vigilaSoberania(); tickIA(t); }
  const atac = E.g.filter(g => g.estado === 'atacando' && g.n > 0);
  // Defensa: tus grupos armados que tienen a tiro a un enemigo en combate (o los tiene él a ellos) también combaten
  const amenaza = Object.keys(S.guerra || {}).filter(p => !rendido(p)).flatMap(p => guarnicion(p).filter(e => e.hp > 0 && (e.estado === 'combate' || e.estado === 'mov')));
  // (con menos de un disparo siguen hasta gastarlo y volver a rearmarse; antes se quedaban parados. En su base esperan a tener uno entero)
  const def = amenaza.length ? E.g.filter(g => g.estado !== 'atacando' && g.n > 0 && CU[g.k].ataque > 0 && !enViaje(g) && !(g.mun != null && g.mun < (g.estado === 'base' ? 1 : .5))
    && amenaza.some(e => angKm(V3(e.pos), V3(g.pos)) <= Math.max(CU[e.k].alcance_km, CU[g.k].alcance_km, g.estado === 'defensa' ? g.radio : 0) + 5)) : [];
  if (atac.length || def.length) batalla([...atac, ...def], dias, E);
  asaltos(E, t, dias);
  reparar(E, t, dias);
  if (E.g.some(g => g.n <= 0)) {
    for (const g of E.g) if (g.n <= 0) { if (!g._fusion) aviso(`Has perdido todo el grupo de ${ICO[g.k].nom.toLowerCase()} de ${g.lugar}`, 'malo'); SEL.delete(g.id); }
    E.g = E.g.filter(g => g.n > 0); pintaOrdenes(); dirty = true;
  }
  const refresca = BAT.on ? performance.now() - (BAT.refr || 0) > 250 : Math.floor(t / 36e5) !== Math.floor((t - dt) / 36e5);
  if (refresca) { movido = true; BAT.refr = performance.now(); if (!ficha.hidden) pintaOrdenes(true); if (instId) pintaInst(); } // en batalla, 4 veces por segundo
}
// Reparación: las instalaciones y las unidades mecánicas recuperan REPARA (20 %) de su vida máxima por día de juego,
// si llevan al menos un día sin recibir daño. Lo que llega al 0 % queda destruido para siempre: en un grupo, las unidades
// perdidas no vuelven (la vida máxima es la de las que siguen vivas, n × vida); una instalación destruida, tampoco.
// El personal no se repara. nMax solo guarda con cuántas unidades empezó el grupo, para contar las destruidas.
const REPARA = .2, MECANICO = k => !PERSONAL[k];
function reparar(E, t, dias) {
  const cura = g => {
    const enBase = CU[g.k].repara_base;   // los aviones: solo en su base y casi al llegar (1 h sin recibir daño), pero más deprisa
    if (!MECANICO(g.k) || g.hp <= 0 || t - (g.ult || 0) < (enBase ? 36e5 : 864e5) || (enBase && g.estado && g.estado !== 'base')) return;
    const max = g.n * CU[g.k].vida; if (g.hp >= max) return;
    g.hp = Math.min(max, g.hp + (enBase || REPARA) * max * dias);
  };
  E.g.forEach(cura);
  for (const g of E.g) { // rearme: en base, recargan toda la munición en rearme_h horas
    const c = CU[g.k]; if (!c.municion || g.estado !== 'base') continue;
    const max = g.n * c.municion; if (g.mun >= max) { g.mun = Math.min(g.mun, max); continue; }
    g.mun = Math.min(max, g.mun + max * dias * 24 / (c.rearme_h || 12));
  }
  for (const L of Object.values(S.enemigos || {})) L.forEach(cura);
  for (const [id, r] of Object.entries(S.danos || {})) {
    if (r.hp <= 0 || t - (r.ult || 0) < 864e5) continue;
    r.hp = Math.min(r.max, r.hp + REPARA * r.max * dias); movido = true;
    if (r.hp >= r.max) { delete S.danos[id]; aviso(`${r.tipo} ${r.nombre} reparada del todo`); }
  }
}
const salud = (hp, max) => Math.max(0, Math.min(100, max ? hp / max * 100 : 0));
const colorSalud = p => p > 60 ? 'ok' : p > 30 ? 'med' : 'mal';
// Barra de salud con su porcentaje (vista de detalle de unidades e instalaciones)
const barraSalud = (hp, max) => { const p = salud(hp, max); return `<span class="salud ${colorSalud(p)}"><i><s style="width:${p}%"></s></i><b>${Math.floor(p)} %</b></span>`; }; // hacia abajo: 100 % solo si está entero

// Batalla: todos tus grupos que están atacando disparan y reciben fuego a la vez.
// - Tu fuego: cada grupo dispara a lo enemigo a su alcance, primero a lo que puede dañarle y luego a lo más cercano;
//   después, a las instalaciones. La eficacia depende de la clase del blanco (contra[clase]).
// - Fuego enemigo: cada guarnición (y cada base aérea con defensa) dispara una vez y reparte su daño entre tus grupos
//   a su alcance, en proporción al número de unidades de cada uno.
function batalla(atac, dias, E) {
  const propio = E.pais, enemigos = new Set(), armadas = new Map(), M = { tiros: 0, ellos: 0, hecho: 0, vistos: new Set(), municionDias: 0, fuego: [], paises: new Set() };   // paises: contra quién se combate
  // Refuerzos de países en guerra contigo que están en camino o combatiendo: luchan estén donde estén
  const movil = [];
  for (const pais in S.guerra || {}) for (const e of guarnicion(pais)) if (enMarchaE(e) && e.hp > 0) movil.push(e);
  const atacados = new Map();   // país atacado → posición de uno de tus grupos (para su respuesta)
  for (const g of atac) {
    const c = CU[g.k], p = V3(g.pos);
    g._cerca ??= g.alerta ? [] : instalacionesCerca(p, Math.max(c.alcance_km, 5) + 400, propio);
    // A quién se combate: a los países en guerra contigo y al que se ha ordenado atacar (el del blanco o el del punto elegido).
    // Los neutrales no entran aunque queden a tiro: si no, atacar Tánger con un destructor era declarar la guerra a Portugal
    const suelo = g._sob ??= byId.get(idAt(...toUV(p)).o)?.jug, B = blancoDe(g), alc = alcanceDe(g);
    const orden = B ? B.pais : g.estado !== 'atacando' || !g.obj ? null : g.contra !== undefined ? g.contra : byId.get(idAt(...toUV(V3(g.obj))).o)?.jug, contra = S.conquistas?.[orden] ? null : orden;
    const vale = g._vale = s => !!s && s !== propio && SOB.has(s) && !rendido(s) && (s === contra || !!S.guerra?.[s]);
    g._enem = g.alerta ? [] : [...new Set([contra, suelo])].filter(vale).flatMap(guarnicion);   // quien acude a defender el país, solo contra las fuerzas que atacan
    if (movil.length) g._enem = [...new Set([...g._enem, ...movil])];
    g._enem = g._enem.filter(e => !rendido(e.pais));
    g._enem.forEach(e => enemigos.add(e));
    if (B) { if (vale(B.pais) && vivosDe(B).some(e => angKm(p, V3(e.pos)) <= alc)) atacados.set(B.pais, p); }
    else if (!g.alerta) {
      if (vale(suelo)) atacados.set(suelo, p);
      for (const i of g._cerca) if (vale(i.sob) && !atacados.has(i.sob) && angKm(p, i.pos) <= alc) atacados.set(i.sob, p);
    }
    for (const i of g._cerca) if (i.arma && vale(i.sob)) armadas.set(i.id, i);
    g._recibe = 0;
  }
  // Fuego enemigo (con el estado de este instante)
  const reparte = (dano, blancos, f) => { const W = blancos.reduce((s, g) => s + g.n, 0); for (const g of blancos) g._recibe += dano * g.n / W * f(g); };
  for (const e of enemigos) {
    if (e.hp <= 0) continue; const ce = CU[e.k], pe = V3(e.pos), alc = Math.max(ce.alcance_km, 1) + 5;
    const bl = atac.filter(g => ce.contra[CU[g.k].clase] > 0 && angKm(pe, V3(g.pos)) <= alc);
    if (bl.length) { M.paises.add(e.pais); reparte(Math.ceil(e.hp / ce.vida) * ce.ataque * ce.disparos_dia * dias, bl, g => ce.contra[CU[g.k].clase]); M.fuego.push([e.pos, bl[Math.floor(Math.random() * bl.length)].pos, ce, CU[bl[0].k].clase]); }
  }
  for (const i of armadas.values()) {
    if (vidaInst(i) <= 0) continue;
    const bl = atac.filter(g => i.arma.contra[CU[g.k].clase] > 0 && angKm(i.pos, V3(g.pos)) <= i.arma.alcance_km);
    if (bl.length) { reparte(i.arma.ataque * i.arma.disparos_dia * dias, bl, g => i.arma.contra[CU[g.k].clase]); M.fuego.push([A3(i.pos), bl[0].pos, null, 'aire']); }
  }
  // Tu fuego. dano es ataque «bruto»: contra cada blanco se aplica su eficacia y se gasta en proporción
  for (const g of atac) {
    const c = CU[g.k], p = V3(g.pos), alc = Math.max(c.alcance_km, 1, g.estado === 'defensa' ? g.radio : 0) + 5;   // defendiendo: intercepta en todo su radio
    // Disparos posibles en este intervalo, limitados por la munición que le queda al grupo
    let tiros = g.n * c.disparos_dia * dias; if (g.mun != null && g.mun - tiros < .5) tiros = g.mun;   // el último medio disparo sale con el anterior: si no, se perdía al volver a rearmarse
    if (tiros <= 0 || !c.ataque) continue;
    let dano = tiros * c.ataque; const tiros0 = tiros;
    // Blancos: primero lo que puede dañar a este grupo (tropas o bases con defensa), luego tropas, luego instalaciones.
    // Si se le ha ordenado atacar a una unidad concreta, todo su fuego va a ella hasta destruirla
    const blancos = [], B = blancoDe(g);
    for (const e of g._enem) if (e.hp > 0 && c.contra[CU[e.k].clase] > 0 && (!B || B.ids.includes(e.id))) { const d = angKm(p, V3(e.pos)); if (d <= alc) blancos.push({ e, f: c.contra[CU[e.k].clase], d, pri: CU[e.k].contra[c.clase] > 0 ? 0 : 1 }); }
    if (c.contra.inst > 0 && !B) for (const i of g._cerca) if (vidaInst(i) > 0 && g._vale(i.sob)) { const d = angKm(p, i.pos); if (d <= alc) blancos.push({ i, f: c.contra.inst, d, pri: i.arma?.contra[c.clase] > 0 ? 0 : 2 }); }
    blancos.sort((a, b) => a.pri - b.pri || a.d - b.d);
    // vida enemiga al alcance (para la barra de batalla) y un disparo visual hacia el primer blanco
    // (cada blanco cuenta una sola vez aunque lo tengan a tiro varios grupos)
    for (const b of blancos) { const q = b.e || b.i.id; M.paises.add(b.e ? b.e.pais : b.i.sob); if (!M.vistos.has(q)) { M.vistos.add(q); M.ellos += b.e ? b.e.hp : vidaInst(b.i); } }
    if (blancos[0]) M.fuego.push([g._orb ? A3(g._orb[0]) : g.pos, blancos[0].e ? blancos[0].e.pos : A3(blancos[0].i.pos), c, blancos[0].e ? CU[blancos[0].e.k].clase : 'inst', !blancos[0].e]);
    if (g.mun != null) M.municionDias = Math.max(M.municionDias, g.mun / Math.max(1, g.n * c.disparos_dia)); else M.municionDias = Infinity;
    for (const b of blancos) {
      if (dano <= 0) break;
      if (b.e) { const e = b.e, d = Math.min(dano * b.f, e.hp), n0 = e.n; e.hp -= d; M.hecho += d; e.ult = ahora(); dano -= d / b.f; e.n = Math.max(0, Math.ceil(e.hp / CU[e.k].vida)); anotaBaja(e.pais, e.k, n0 - e.n); continue; }
      // contra instalaciones cuenta el poder destructivo de cada misil o proyectil (dano_inst), no el ataque
      const i = b.i; S.danos ??= {}; if (!c.dano_inst) continue;
      const r = S.danos[i.id] ??= { hp: i.max, max: i.max, pos: A3(i.pos), nombre: i.nombre, tipo: i.tipo };
      const disp = dano / c.ataque, d = Math.min(disp * c.dano_inst, r.hp); r.hp -= d; M.hecho += d; r.ult = ahora(); dano -= d / c.dano_inst * c.ataque; movido = true;
      if (r.hp <= 0) { const t = `${i.tipo} ${i.nombre} ${/^(Aeropuerto|Aeródromo|Puerto)/.test(i.tipo) ? 'destruido' : 'destruida'}`; aviso(t, 'bueno', { pos: i.pos }, true); anotaLog(i.sob, t); }
    }
    M.tiros += tiros0 - Math.max(0, dano) / c.ataque;
    // Gasta munición por los disparos hechos (si no había blancos, no dispara); sin munición, vuelve a rearmarse
    if (g.mun != null) {
      g.mun = Math.max(0, g.mun - (tiros0 - Math.max(0, dano) / c.ataque));
      if (g.mun < .5) sinMunicion(g);
    }
  }
  for (const [pais, p] of atacados) refuerzos(pais, p, atac);
  if (atacados.size) BAT.pais = [...atacados.keys()][0];
  for (const p of atacados.keys()) M.paises.add(p);
  // Daño recibido
  let recibido = 0;
  for (const g of atac) recibido += g._recibe || 0;
  modoBatalla(atac, M, recibido);
  for (const g of atac) {
    if (!(g._recibe > 0)) continue;
    const antes = g.n; g.hp = Math.max(0, g.hp - g._recibe); g.n = Math.ceil(g.hp / CU[g.k].vida); g.ult = ahora();
    if (g.mun != null && antes) g.mun = Math.min(g.mun, g.mun * g.n / antes);
    if (g.n < antes) { perdidas.set(g.k, (perdidas.get(g.k) || 0) + antes - g.n); anotaBaja(propio, g.k, antes - g.n); movido = true; }
  }
}

// Grupo que se queda sin munición: vuelve a su base a rearmarse (si ya está en ella, se queda)
function sinMunicion(g) {
  const defendia = !!g.alerta;   // acudió a defender el país: pueden ser muchos grupos a la vez, así que va solo al registro
  g.mun = 0; rumboABase(g, eligeBase(g, g.vuelta || S.vuelta || 'origen') || { b: { pos: casa(g).pos, nombre: casa(g).lugar }, ruta: [[...casa(g).pos]] }, false, ahora() + 36e5);
  aviso(`${ICO[g.k].nom} (${fmt(g.n)}) sin munición: ${g.estado === 'base' ? `se rearman en ${g.lugar}` : `vuelven a ${g.lugar} para rearmarse`}`, '', null, defendia);
}

// --- Modo batalla: barra de batalla y efectos visuales ---
// Las batallas van en tiempo real, como el resto del juego: ni cámara lenta ni rápida. El reloj solo cambia de velocidad
// si el jugador pulsa ×1, ×2, ×5 o ×10 (Miguel). Duran lo que tarde un bando en caer, retirarse o quedarse sin munición.
const BAT = { on: false, ini: 0, ult: 0, nom: '', nos0: 0, ellos0: 0, nos: 0, ellos: 0, prev: 0, sinMun: false, refr: 0 };
function modoBatalla(atac, M, recibido) {
  const now = performance.now();
  if (!(M.tiros > 0 || recibido > 0)) return;
  // Vida de cada bando ya descontado el daño de este instante: si no, al caer el último quedaba un resto y no se daba por victoria o derrota
  const nos = atac.reduce((s, g) => s + Math.max(0, g.hp - (g._recibe || 0)), 0), ellos = Math.max(0, M.ellos - M.hecho), nosMax = atac.reduce((s, g) => s + g.nMax * CU[g.k].vida, 0);
  if (!BAT.on) {
    // Una pausa de unos segundos sin disparos cierra la batalla; si se reanuda poco después en el mismo sitio, es la misma
    // (conserva su registro de bajas y, si la ocultaste, sigue oculta). El cartel «Batalla en…», la alarma y el aviso salen
    // una sola vez por conflicto: la primera vez que combates contra ese país en esta guerra (Miguel)
    const sigue = now - (BAT.fin || -1e9) < 60000 && BAT.pos && angKm(V3(BAT.pos), V3(atac[0].pos)) < 300;
    const paises = [...M.paises].filter(p => S.guerra?.[p]), nuevo = paises.length ? paises.some(p => !S.guerra[p].anunciada) : !sigue;
    for (const p of paises) S.guerra[p].anunciada = true;
    Object.assign(BAT, { on: true, ini: now, iniJ: ahora(), nom: sigue ? BAT.nom : atac[0].blanco?.lugar || (atac[0].estado !== 'atacando' && S.alerta?.pos && angKm(V3(S.alerta.pos), V3(atac[0].pos)) < 600 && S.alerta.sitio) || atac[0].objNom || atac[0].lugar, pos: sigue ? BAT.pos : [...atac[0].pos], nos0: nosMax, ellos0: Math.max(M.ellos, 1), prev: now });
    if (!sigue) { BAT.oculta = false; $('batLog').innerHTML = ''; bajasPend.clear(); BAT.pais = null; $('batSobF').hidden = true; }
    formaBatalla(); if (!BAT.oculta) $('batalla').hidden = false;
    if (nuevo) { aviso(`¡Comienza la batalla en ${BAT.nom}!`, 'malo', atac[0].pos); sfx('alarma', { tipo: 'combate', txt: `Batalla en ${BAT.nom}`, donde: { pos: atac[0].pos } }); snap(); }
  }
  BAT.ult = now; BAT.tJ = ahora(); BAT.nos = nos; BAT.ellos = ellos; BAT.ellos0 = Math.max(BAT.ellos0, M.ellos); BAT.nos0 = Math.max(BAT.nos0, nosMax); BAT.sinMun = M.municionDias < .01;
  // Efectos: unos pocos proyectiles por segundo real por cada línea de fuego
  const dtR = Math.min(.1, (now - BAT.prev) / 1000); BAT.prev = now;
  for (const [de, a, c, clase, inst] of M.fuego) if (Math.random() < dtR * 2.2) disparo(de, a, c, clase, inst);
}
// --- Registro de bajas de la batalla: «🇪🇸 1 caza caído en combate» ---
// Tus bajas y las enemigas que caen ante tus unidades (nunca los totales del enemigo). Se juntan en tandas de ~1 s por
// país y tipo para no llenar el panel de líneas sueltas; las más recientes, arriba.
const BAJA = {  // [singular, plural, femenino]
  efectivos_activos: ['soldado', 'soldados'], reservistas: ['reservista', 'reservistas'], paramilitares: ['paramilitar', 'paramilitares'],
  espias: ['espía', 'espías'], tanques: ['tanque', 'tanques'], aviones_combate: ['caza', 'cazas'], helicopteros_ataque: ['helicóptero', 'helicópteros'], drones: ['dron', 'drones'],
  portaaviones: ['portaaviones', 'portaaviones'], cruceros: ['crucero', 'cruceros'], destructores: ['destructor', 'destructores'],
  fragatas: ['fragata', 'fragatas', 1], corbetas: ['corbeta', 'corbetas', 1], buques_anfibios: ['buque anfibio', 'buques anfibios'],
  submarinos_nucleares: ['submarino nuclear', 'submarinos nucleares'], submarinos_convencionales: ['submarino convencional', 'submarinos convencionales'],
  baterias_antiaereas: ['batería antiaérea', 'baterías antiaéreas', 1],
};
const bandera = pais => { const c = SOB.get(pais)?.iso2; return /^[A-Z]{2}$/i.test(c || '') ? String.fromCodePoint(...[...c.toUpperCase()].map(x => 0x1F1A5 + x.charCodeAt(0))) : '🏳️'; };
function textoBaja(k, n) {
  const [s1, sn, fem] = BAJA[k] || [SING[k]?.toLowerCase() || k, ICO[k]?.nom.toLowerCase() || k], cl = CU[k].clase;
  const v = cl === 'blindado' || (cl === 'tierra' && MECANICO(k)) ? 'destruid' : cl === 'mar' || cl === 'sub' ? 'hundid' : 'caíd';
  return `${fmt(n)} ${n === 1 ? s1 : sn} ${v}${fem ? 'a' : 'o'}${n === 1 ? '' : 's'}${v === 'caíd' ? ' en combate' : ''}`;
}
const bajasPend = new Map(); let bajasT = 0;
function anotaBaja(pais, k, n) { if (n > 0 && pais) { const c = pais + '|' + k; bajasPend.set(c, (bajasPend.get(c) || 0) + n); } }
function anotaLog(pais, txt) {
  const li = document.createElement('li'), d = new Date(ahora());
  li.className = pais === S.jugador?.pais ? 'nos' : '';
  li.innerHTML = `<span class="fl" title="${esc(SOB.get(pais)?.nombre || '')}">${bandera(pais)}</span><span class="tx">${esc(txt)}</span><span class="h">${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}</span>`;
  const ol = $('batLog'); ol.prepend(li);
  while (ol.children.length > 60) ol.lastChild.remove();
}
function vuelcaBajas() {
  for (const [c, n] of bajasPend) { const [pais, k] = c.split('|'); anotaLog(pais, textoBaja(k, n)); }
  bajasPend.clear();
}
function finBatalla() {
  vuelcaBajas();
  BAT.on = false; BAT.fin = performance.now();
  const nos = BAT.nos / BAT.nos0, ellos = BAT.ellos / BAT.ellos0;
  const res = nos <= .001 ? ['Derrota', 'malo'] : ellos <= .001 ? ['Victoria', 'bueno'] : BAT.sinMun ? ['Retirada: sin munición', ''] : ['Fin del enfrentamiento', ''];
  $('batTit').textContent = `${res[0]} · ${BAT.nom}`; $('batalla').classList.remove('bueno', 'malo'); if (res[1]) $('batalla').classList.add(res[1]);
  $('batRit').textContent = `Duró ${durJ((BAT.tJ - BAT.iniJ) / 36e5)} de juego · ${crono(BAT.ult - BAT.ini)} reales`; $('batT').textContent = crono(BAT.ult - BAT.ini);
  // Victoria o derrota se avisan al momento; un final sin vencedor, solo si la batalla no se reanuda en 10 s (si no, cada
  // pausa en los disparos lanzaba otro «Fin del enfrentamiento»)
  const fin = BAT.fin, nom = BAT.nom;
  if (res[1]) aviso(`${res[0]} en ${nom}`, res[1]); else setTimeout(() => { if (!BAT.on && BAT.fin === fin) aviso(`${res[0]} en ${nom}`); }, 10000);
  setTimeout(() => { if (!BAT.on && BAT.fin === fin) $('batalla').hidden = true; }, 15000);   // tiempo para leer el registro de bajas
}
// Tiempo real que lleva la batalla: «45 s», «3:20»
const crono = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function pintaBatalla(now) {
  if (BAT.on && TJ?.pausa) { const d = now - (BAT.pinta || now); BAT.ini += d; BAT.ult += d; }   // la pausa no cuenta
  BAT.pinta = now;
  if (BAT.on && now - BAT.ult > 1800) finBatalla();     // sin disparos ni daños: se acabó
  if (!BAT.on) return;
  if (now - bajasT > 900) { bajasT = now; vuelcaBajas(); }
  const nos = salud(BAT.nos, BAT.nos0), ellos = salud(BAT.ellos, BAT.ellos0);
  $('batalla').classList.remove('bueno', 'malo');
  $('batTit').textContent = `Batalla en ${BAT.nom}`;
  $('batNos').style.width = $('batMNos').style.width = nos + '%'; $('batNosP').textContent = $('batMNosP').textContent = Math.floor(nos) + ' %';
  $('batEllos').style.width = $('batMEllos').style.width = ellos + '%'; $('batEllosP').textContent = $('batMEllosP').textContent = Math.floor(ellos) + ' %';
  $('batT').textContent = crono(now - BAT.ini);
  if (BAT.pais && now - (BAT.sobT || 0) > 250) {
    BAT.sobT = now; const sb = soberania(BAT.pais) * 100;
    $('batSobF').hidden = false; $('batSobN').textContent = 'Soberanía ' + bandera(BAT.pais);
    $('batSob').style.width = sb + '%'; $('batSobP').textContent = Math.floor(sb) + ' %';
  }
  $('batProg').style.width = 100 - Math.min(nos, ellos) + '%';
  $('batRit').textContent = `${durJ((BAT.tJ - BAT.iniJ) / 36e5)} de juego · ${crono(now - BAT.ini)} reales`;
}
// «Ver» centra la batalla (también cuando te defiendes y no hay grupos tuyos atacando)
$('batIr').onclick = () => { const p = (S.ejercito?.g || []).find(g => g.estado === 'atacando')?.pos || BAT.pos; if (p) { const [lon, lat] = uvToLonLat(...toUV(V3(p))); verEn(lon, lat, Math.max(S.zoom, 6)); } };
// En móvil la barra de batalla es compacta (una línea con las dos barras de fuerzas) para no tapar el combate; al tocarla
// se despliega con el registro de bajas. La ✕ la oculta hasta la próxima batalla.
let batGrande = false;
function formaBatalla() { const c = MOVIL.matches && !batGrande; $('batalla').classList.toggle('compacta', c); $('batPl').setAttribute('aria-expanded', !c); $('batPl').setAttribute('aria-label', c ? 'Ver el detalle de la batalla' : 'Plegar la barra de batalla'); }
$('batPl').onclick = () => { batGrande = !batGrande; formaBatalla(); };
$('batX').onclick = () => { $('batalla').hidden = true; BAT.oculta = true; };
$('batalla').addEventListener('click', e => { if (MOVIL.matches && !e.target.closest('button,.bt-log')) { batGrande = !batGrande; formaBatalla(); } });
MOVIL.addEventListener('change', formaBatalla);

// Proyectiles (misiles, bombas, proyectiles, torpedos, trazadoras) y explosiones sobre el globo
// Como mucho FX_MAX efectos a la vez; a partir de FX_ANIMA, las explosiones nuevas salen con dibujo fijo (en una batalla grande no se distingue y cuestan mucho menos)
const FX_MAX = LIGERO ? 30 : 60, FX_ANIMA = LIGERO ? 8 : 16;
const FX = [], fxEl = $('efectos'), EF = 'iconos/efectos/';
function icoDisparo(c, clase) {
  if (!c || c.antimisil) return EF + '15_misil_tierra_aire.svg';            // defensa antiaérea de una base o batería
  if (c === CU.drones) return EF + '21_bomba_aerea.svg';
  if (c.clase === 'aire') return clase === 'aire' ? EF + '14_misil_aire_aire.svg' : EF + '22_bomba_guiada_laser.svg';
  if (c.clase === 'mar') return clase === 'aire' ? EF + '15_misil_tierra_aire.svg' : clase === 'mar' ? EF + '16_misil_antibuque.svg' : EF + '12_misil_crucero.svg';
  if (c.clase === 'sub') return clase === 'inst' ? EF + '12_misil_crucero.svg' : EF + '25_torpedo.svg';
  if (c.clase === 'blindado') return EF + '24_proyectil_artilleria.svg';
  return null;                                                              // personal: trazadora
}
const fxImg = src => { const s = pintado(src, src, 22, 1, 1, [[0, 0, 4, 'rgba(255,200,80,.8)']]); return s ? `<img class="pin" src="${s.src}" alt="">` : `<img src="${src}" alt="">`; };   // proyectil con su resplandor ya pintado
function disparo(de, a, c, clase, inst) {
  if (FX.length > FX_MAX) return;
  if (Math.random() < .35) sfx('disparo');
  const p0 = V3(de).normalize(), p1 = V3(a).normalize(), jit = () => (Math.random() - .5) * 2e-4;
  p1.x += jit(); p1.y += jit(); p1.z += jit(); p1.normalize();
  const src = icoDisparo(c, clase), el = document.createElement('div');
  el.className = src ? 'fx-p' : 'fx-t'; if (src) el.innerHTML = fxImg(src);
  fxEl.appendChild(el);
  FX.push({ el, p0, p1, t0: performance.now(), dur: src ? 900 + Math.random() * 700 : 350 + Math.random() * 250, gordo: (inst || clase === 'mar') && c !== CU.drones });   // los drones llevan poca carga: explosión pequeña
}
function explosion(p, gordo, h = null) {   // h: en el aire, a esa altura (interceptación de un misil)
  if (gordo) { const fuera = fueraDeVista(p.x !== undefined ? A3(p) : p), ya = performance.now(); sfx('explosion', fuera && ya - senalComb > 12000 && S.jugador ? (senalComb = ya, { tipo: 'combate', txt: 'Combate fuera de la vista', donde: { pos: p.x !== undefined ? A3(p) : p } }) : null); }
  const el = document.createElement('div'); el.className = 'fx-e' + (gordo ? ' g' : h !== null ? ' aa' : '');
  const src = h !== null ? '61_intercepcion_misil' : gordo ? (Math.random() < .5 ? '32_bola_fuego_mediana' : '33_bola_fuego_grande') : '31_impacto_pequeno';
  const fijo = FX.length > FX_ANIMA && pintado('fijo' + src, EF + src + '.svg', ICO_PX, 1, 1, [], 0);
  el.innerHTML = `<img${fijo ? ' class="pin"' : ''} src="${fijo ? fijo.src : EF + src + '.svg'}" alt="">`; el.style.display = 'none'; fxEl.appendChild(el);   // oculta hasta que pintaEfectos la coloque
  FX.push({ el, p0: p, p1: p, h: h || 0, t0: performance.now(), dur: h !== null ? 1800 : 1100, exp: true });
}
// Interceptor de una batería hacia un misil enemigo: sube hasta la altura del misil (h, sobre el suelo) y llega en ms reales
function interceptor(de, a, h, ms, retraso) {
  if (FX.length > FX_MAX) return;
  const el = document.createElement('div'); el.className = 'fx-p'; el.style.display = 'none'; el.innerHTML = fxImg(EF + '15_misil_tierra_aire.svg'); fxEl.appendChild(el);
  FX.push({ el, p0: V3(de).normalize(), p1: a.clone(), h, t0: performance.now() + retraso, dur: Math.max(200, ms - retraso), mudo: true });
}
function pintaEfectos(now) {
  if (!FX.length) return;
  const cam = camera.position.clone().normalize(), W = innerWidth, H = innerHeight;
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i], k = (now - f.t0) / f.dur;
    if (k < 0 && f.mudo) continue;   // interceptor que aún no ha salido (el resto se coloca ya, aunque el fotograma vaya un poco por detrás)
    if (k >= 1) { f.el.remove(); FX.splice(i, 1); if (!f.exp && !f.mudo) explosion(f.p1, f.gordo); continue; }
    const alto = q => R + .35 + (f.h || 0) * (f.exp ? 1 : q);
    const ang = f.p0.angleTo(f.p1), eje = f.p0.clone().cross(f.p1).normalize();
    const p = ang > 1e-6 ? f.p0.clone().applyAxisAngle(eje, ang * k) : f.p0.clone();
    if (p.dot(cam) < .15) { f.el.style.display = 'none'; continue; }
    const v = p.clone().multiplyScalar(alto(k)).project(camera), x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
    let rot = 0;
    if (!f.exp) { const q = (ang > 1e-6 ? f.p0.clone().applyAxisAngle(eje, ang * Math.min(1, k + .02)) : p.clone()).multiplyScalar(alto(Math.min(1, k + .02))).project(camera); rot = Math.atan2((1 - q.y) / 2 * H - y, (q.x + 1) / 2 * W - x) * 180 / Math.PI + 90; }
    f.el.style.display = ''; f.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${rot}deg)`;
    if (f.exp) f.el.style.opacity = k < .75 ? 1 : (1 - k) / .25;
  }
}

// --- Misiles balísticos: lanzamiento, vuelo e impacto ---
// Cada lanzador dispara un misil de un solo uso a un punto dentro de su alcance; tras la preparación vuela a vuelo_kmh y al
// llegar daña todo lo que hay en su radio (instalaciones y unidades de cualquier bando, también las tuyas). Atacar un país
// es entrar en guerra con él; un arma nuclear, además, hunde tu relación con el mundo entero.
// Ventana de confirmación para lo que no tiene vuelta atrás. Devuelve una promesa con true si se acepta
let confirmaFin = null, confirmaT = 0;
// En táctil, al tocar el mapa la ventana se abre al levantar el dedo y el navegador manda después el «clic» de ese mismo toque,
// que caería en la ventana (cancelando o, peor, aceptando el ataque): se ignoran los clics de los primeros 350 ms
const confirmaLista = () => performance.now() - confirmaT > 350;
function confirma(titulo, texto, ok = 'Confirmar') {
  const el = $('confirma'); confirmaFin?.(false);
  el.innerHTML = `<b>${esc(titulo)}</b><p>${texto}</p><div class="acc"><button class="sec" data-no>Cancelar</button><button class="pri peligro" data-si>${esc(ok)}</button></div>`;
  el.hidden = false; $('velo2').hidden = false; confirmaT = performance.now(); el.querySelector('[data-si]').focus();
  return new Promise(fin => { confirmaFin = si => { confirmaFin = null; el.hidden = true; $('velo2').hidden = true; fin(si); }; });
}
$('confirma').addEventListener('click', e => { if (!confirmaLista()) return; if (e.target.closest('[data-si]')) confirmaFin?.(true); else if (e.target.closest('[data-no]')) confirmaFin?.(false); });
$('velo2').addEventListener('click', () => { if (confirmaLista()) confirmaFin?.(false); });
function lanzar(L, p, conf, bl = null, sitio = null) {   // bl: contra una unidad concreta (p es donde está ahora); sitio: como en ordenar()
  const yo = S.jugador.pais, suelo = sitio?.contra || byId.get(idAt(...toUV(p)).o)?.jug;
  if (!bl && L.some(g => SOLO_SUB(g.k))) {   // los antisubmarinos van siempre a por un submarino a la vista: el más cercano al punto
    if (L.some(g => !SOLO_SUB(g.k))) { aviso('Los misiles antisubmarinos solo se lanzan contra submarinos: se quedan donde están', 'malo'); L = L.filter(g => !SOLO_SUB(g.k)); }
    else {
      const e = enemigoCerca(p, Math.max(12, Math.min(150, 70 / ESC * RT)), true, e => CU[e.k].clase === 'sub');
      if (!e) { aviso('Los misiles antisubmarinos necesitan un submarino enemigo a la vista: no ves ninguno en ese punto. Acerca barcos o aviones para descubrirlo', 'malo'); return; }
      p = V3(e.pos); bl = { pais: e.pais, k: e.k, ids: guarnicion(e.pais).filter(x => x.k === e.k && x.hp > 0 && angKm(V3(x.pos), p) < 2).map(x => x.id) };
    }
  }
  if (bl) {   // los que no pueden dañar a ese blanco se quedan: un misil balístico no alcanza a un submarino sumergido
    const no = L.filter(g => !misilVale(g.k, bl.k));
    if (no.length) aviso(`${[...new Set(no.map(g => ICO[g.k].nom))].join(', ')}: no pueden dañar a ${minus(ICO[bl.k].nom)}, se quedan donde están`, 'malo');
    L = L.filter(g => misilVale(g.k, bl.k)); if (!L.length) { apuntar(false); pintaOrdenes(); return; }
  }
  if (suelo === yo && !bl) {   // en tu territorio, solo contra tropas enemigas que tengas a la vista: el misil va a por la más cercana al punto
    const e = enemigoCerca(p, Math.max(12, Math.min(150, 70 / ESC * RT)), true);   // a 70 px como mucho: con el dedo es fácil no acertar en el icono
    if (!e) { aviso('En tu territorio solo puedes lanzar misiles contra tropas enemigas: no ves ninguna en ese punto', 'malo'); return; }
    p = V3(e.pos); bl = { pais: e.pais, k: e.k, ids: guarnicion(e.pais).filter(x => x.k === e.k && x.hp > 0 && angKm(V3(x.pos), p) < 2).map(x => x.id) };
  }
  const sob = bl ? bl.pais : suelo, km = g => angKm(V3(g.pos), p);
  if (sob && estadoDiplo(sob) === 'alianza') { aviso(`${SOB.get(sob).nombre} es tu aliado: rompe la alianza antes de atacarlo`, 'malo'); return; }
  const fuera = L.filter(g => km(g) > CU[g.k].alcance_km);
  if (fuera.length) aviso(`Fuera de alcance: ${fuera.map(g => `${ICO[g.k].nom.toLowerCase()} (alcance ${fmt(CU[g.k].alcance_km)} km, el objetivo está a ${fmt(km(g))} km)`).join('; ')}`, 'malo');
  L = L.filter(g => km(g) <= CU[g.k].alcance_km && !enViaje(g)); if (!L.length) { apuntar(false); pintaOrdenes(); return; }
  if (!conf) {
    const nuc = L.filter(g => CU[g.k].misil.nuclear), cant = Math.min(CANT || Infinity, L.reduce((s, g) => s + g.n, 0)), paz = sob && !S.guerra?.[sob], nom = bl ? enBlanco(bl, p) : sitio?.nom || nombreLugar(p);
    const mio = suelo === yo || L.some(g => SOLO_SUB(g.k)) ? loMio(p, Math.max(...L.map(g => CU[g.k].misil.radio_km)), L) : '';
    if (nuc.length || paz || mio) {
      const kt = Math.max(...L.map(g => CU[g.k].misil.kt || 0));
      confirma(nuc.length ? 'Lanzar un arma nuclear' : paz ? `Atacar a ${SOB.get(sob).nombre}` : suelo === yo ? 'Lanzar sobre tu territorio' : 'Lanzar cerca de tus submarinos',
        `Vas a lanzar ${fmt(cant)} ${cant === 1 ? 'misil' : 'misiles'} sobre <b>${esc(nom)}</b>${nuc.length ? `, con cabezas de hasta ${kt >= 1000 ? fmt(kt / 1000) + ' Mt' : fmt(kt) + ' kt'}. Arrasará la zona y <b>el mundo entero te condenará</b>` : ''}.${paz ? ` Estás en paz con ${esc(SOB.get(sob).nombre)}: <b>entrarás en guerra</b> y sus aliados reaccionarán.` : ''}${mio ? ` <b>También dañará lo tuyo</b>: ${mio}.` : ''} No se puede deshacer.`,
        nuc.length || !paz ? 'Lanzar' : 'Atacar').then(si => { if (si) lanzar(L, p, true, bl, sitio); else { apuntar(false); pintaOrdenes(); } });
      return;
    }
  }
  L = separa(L, Math.min(CANT || Infinity, L.reduce((s, g) => s + g.n, 0)));
  const E = ejercito(), t = ahora(), nombre = bl ? enBlanco(bl, p) : sitio?.nom || nombreLugar(p); let n = 0, llega = 0;
  for (const g of L) {
    const c = CU[g.k], sale = t + prepara(g.k), v = { k: g.k, n: g.n, de: [...g.pos], a: A3(p), sale, llega: sale + Math.max(VUELO_MIN_H, km(g) / c.misil.vuelo_kmh) * 36e5, nombre, pais: sob || null, ...(sob ? { contra: sob } : {}), ...(bl ? { blanco: { pais: bl.pais, ids: [...bl.ids] }, a0: A3(p) } : {}) };
    (S.vuelos ??= []).push(v); n += g.n; llega = Math.max(llega, v.llega);
    E.max -= g.n * c.vida; g.n = 0; g.hp = 0; g._fusion = true;    // se gastan: no cuentan como perdidos
  }
  aviso(`${fmt(n)} ${TJ.pausa ? (n === 1 ? 'misil saldrá' : 'misiles saldrán') : n === 1 ? 'misil lanzado' : 'misiles lanzados'} contra ${nombre}${alReanudar()}: impacto en ${dur((llega - t) / 36e5)}`, L.some(g => CU[g.k].misil.nuclear) ? 'malo' : '');
  apuntar(false); SEL.clear(); pintaOrdenes(); dirty = true; snap();
}
// Lo tuyo que alcanzaría un misil que cae en p: instalaciones en pie y unidades (menos las que se lanzan)
function loMio(p, r, L) {
  if (!INST_POS) instalacionesCerca(p, 0);
  const I = [], n = ejercito().g.filter(g => g.n > 0 && !L.includes(g) && angKm(V3(g.pos), p) < r && L.some(m => misilVale(m.k, g.k))).reduce((s, g) => s + g.n, 0);
  if (L.some(m => CU[m.k].misil.contra.inst !== 0)) for (const [id, q] of INST_POS) if (angKm(p, q) < r && !(S.danos?.[id]?.hp <= 0)) { const i = instInfo(id); if (i.sob === S.jugador.pais) I.push(`${i.nombre} (${i.tipo.toLowerCase()})`); }
  return [...I.slice(0, 3).map(esc), I.length > 3 ? `${I.length - 3} instalaciones más` : '', n ? `${fmt(n)} ${n === 1 ? 'unidad' : 'unidades'}` : ''].filter(Boolean).join(', ');
}
// Un misil lanzado contra una unidad corrige el rumbo si esta se mueve, mientras la tengas a la vista y a CORRIGE_KM como mucho de donde
// estaba: si no, unos tanques en marcha recorrían varios kilómetros durante el vuelo y siempre caía detrás
const CORRIGE_KM = 40;
function corrigeVuelos() {
  let ve = null;
  for (const v of S.vuelos) {
    if (!v.blanco) continue;
    const a0 = V3(v.a0), e = cercano(vivosDe(v.blanco).filter(x => angKm(V3(x.pos), a0) <= CORRIGE_KM), V3(v.a));
    if (e && (ve ??= miradas())(v.blanco.pais, V3(e.pos))) v.a = [...e.pos];
  }
}
const VUELO_MIN_H = .3;   // ningún vuelo dura menos de 0,3 h de juego (~7 s reales): que se vea el recorrido
function tickVuelos(t) {
  if (!S.vuelos?.length) return;
  corrigeVuelos(); defiendeCielo(t);
  const ya = S.vuelos.filter(v => v.llega <= t); if (!ya.length) return;
  S.vuelos = S.vuelos.filter(v => v.llega > t); for (const v of ya) impacto(v); snap();
}
// --- Defensa antiaérea contra misiles ---
// Tus baterías que están a menos de su alcance del punto de impacto disparan al misil enemigo en su tramo final, de la más
// cercana a la más lejana y hasta derribarlo: cada una, por_misil interceptores como mucho por misil (combate.json, «antimisil»).
// Cada interceptor gasta munición y acierta con la probabilidad de ese tipo de misil. AA_AVISTA_H horas antes del impacto salen
// los interceptores (v.caen: cuántos misiles caerán; v.tiros: cuántos interceptores se gastan) y AA_CORTA_H antes, lo alcanzan
const AA_AVISTA_H = .08, AA_CORTA_H = .015;   // ~2 s y ~0,4 s reales a velocidad normal
function defiendeCielo(t) {
  for (const v of S.vuelos) {
    if (!v.enemigo || v.visto === 2 || t < v.llega - AA_AVISTA_H * 36e5) continue;
    const corta = v.llega - AA_CORTA_H * 36e5, F = arcoVuelo(v), q = Math.min(1, (corta - v.sale) / (v.llega - v.sale)), sitio = F.en(q), h = F.alto(q) - R - .35;
    if (!v.visto) {
      v.visto = 1; v.caen = v.tiros = 0;
      const p = V3(v.a), bat = ejercito().g.filter(g => ES_AA(g.k) && g.n > 0 && !enViaje(g) && g.mun >= 1).map(g => [angKm(V3(g.pos), p), g]).filter(([d, g]) => d <= CU[g.k].alcance_km).sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < v.n; i++) busca: for (const [, g] of bat) {
        const A = CU[g.k].antimisil;
        for (let c = Math.min(Math.floor(g.mun), g.n * A.por_misil); c > 0; c--) {
          g.mun--; if (t < corta) interceptor(g.pos, sitio, h, (corta - t) / (TJ.k || K_T), Math.min(8, v.tiros) * 110);
          v.tiros++; if (Math.random() < (A.acierto[v.k] || 0)) { v.caen++; break busca; }
        }
      }
      if (v.tiros) sfx('disparo');
      for (const [, g] of bat) if (g.mun < .5) sinMunicion(g);
    }
    if (t < corta) continue;
    v.visto = 2; if (!v.tiros) continue;
    const nuc = CU[v.k].misil.nuclear, uno = v.n === 1, de = SOB.get(v.enemigo).nombre, con = `${v.tiros} ${v.tiros === 1 ? 'interceptor' : 'interceptores'}`, donde = { pos: A3(sitio) };
    if (!v.caen) { aviso(`La defensa antiaérea no logra derribar ${uno ? 'el misil' : 'los misiles'} de ${de}: ${con} sin acierto`, 'malo', donde); continue; }
    const txt = uno ? `Derribado el misil${nuc ? ' nuclear' : ''} de ${de} que iba a ${v.nombre}` : `${v.caen === 1 ? 'Derribado' : 'Derribados'} ${v.caen} de los ${v.n} misiles${nuc ? ' nucleares' : ''} de ${de} que iban a ${v.nombre}`;
    v.n -= v.caen; explosion(sitio, false, h); aviso(`${txt} (${con})`, 'bueno', donde); sfx('explosion', { tipo: 'defensa', txt, donde }); pintaOrdenes(true); dirty = true;
  }
  if (S.vuelos.some(v => v.n <= 0)) { S.vuelos = S.vuelos.filter(v => v.n > 0); snap(); }
}
const caida = (d, r) => d > r ? 0 : d < r / 2 ? 1 : 2 * (1 - d / r);   // daño entero en la mitad central, hasta 0 en el borde
function impacto(v) {
  const c = CU[v.k], m = c.misil, p = V3(v.a), r = m.radio_km, yo = S.jugador.pais, E = ejercito();
  const pais = v.contra || byId.get(idAt(...toUV(p)).o)?.jug, enemigo = pais && pais !== yo && SOB.has(pais) && !S.conquistas?.[pais];
  if (enemigo && !v.enemigo) { guarnicion(pais); if (!S.guerra?.[pais]) { diplo(pais).estado = 'guerra'; guerra(pais); } }
  let tocadas = 0, alcanza = 0; const caen = [], mias = new Set(), fInst = m.contra.inst ?? 1;
  if (!INST_POS) instalacionesCerca(p, 0);
  if (fInst) for (const [id, q] of INST_POS) {
    const f = caida(angKm(p, q), r) * fInst; if (!f) continue;
    const i = instInfo(id), d = S.danos[id] ??= { hp: i.max, max: i.max, pos: A3(q), nombre: i.nombre, tipo: i.tipo }; if (d.hp <= 0) continue;
    d.hp -= m.dano * v.n * f; d.ult = ahora(); tocadas++;
    if (d.hp <= 0) { d.hp = 0; if (v.enemigo && i.sob !== yo) continue; const t = `${i.tipo} ${i.nombre} ${/^(Aeropuerto|Aeródromo|Puerto)/.test(i.tipo) ? 'destruido' : 'destruida'}`; caen.push(t); if (i.sob === yo) mias.add(t); }
  }
  let bajasE = 0, bajasN = 0;
  const golpea = (g, pais) => {
    const f = caida(angKm(p, V3(g.pos)), r) * misilVale(v.k, g.k); if (!f || g.hp <= 0) return 0;
    const n0 = g.n; if (pais !== yo) alcanza++; g.hp = Math.max(0, g.hp - m.dano * v.n * f); g.n = Math.ceil(g.hp / CU[g.k].vida); g.ult = ahora();
    if (n0 > g.n) anotaBaja(pais, g.k, n0 - g.n); return n0 - g.n;
  };
  for (const [pa, L] of Object.entries(S.enemigos || {})) for (const e of L) bajasE += golpea(e, pa);
  for (const g of E.g) { const b = golpea(g, yo); if (b) { bajasN += b; perdidas.set(g.k, (perdidas.get(g.k) || 0) + b); } }
  descubre(p, Math.max(30, r * 3)); dirty = true;
  if (m.nuclear) { (S.impactos ??= []).push({ pos: A3(p), r, t: ahora() }); hongo(p); }
  else for (let i = 0; i < Math.min(6, v.n * 2); i++) { const e1 = p.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), q = p.clone().addScaledVector(e1, (Math.random() - .5) * r / RT * 2).applyAxisAngle(p, Math.random() * 6.3).normalize(); setTimeout(() => explosion(q, true), i * 160); }
  const nom = `${fmt(v.n)} ${v.n === 1 ? 'misil' : 'misiles'}${m.nuclear ? (v.n === 1 ? ' nuclear' : ' nucleares') : ''}${v.enemigo ? ' de ' + SOB.get(v.enemigo).nombre : ''}`;
  if (SOLO_SUB(v.k)) aviso(`${fmt(v.n)} ${v.n === 1 ? 'misil antisubmarino' : 'misiles antisubmarinos'} contra ${v.nombre}: ${bajasE ? `${fmt(bajasE)} ${bajasE === 1 ? 'submarino hundido' : 'submarinos hundidos'}` : alcanza ? 'submarino dañado' : 'sin alcanzar al blanco'}${bajasN ? `, ${fmt(bajasN)} ${bajasN === 1 ? 'submarino propio hundido' : 'submarinos propios hundidos'}` : ''}`, bajasN ? 'malo' : alcanza ? 'bueno' : '', p);
  else aviso(`Impacto de ${nom} en ${v.nombre}: ${tocadas} ${tocadas === 1 ? 'instalación dañada' : 'instalaciones dañadas'}${caen.length ? `, ${caen.length} destruidas` : ''}${bajasE ? `, ${fmt(bajasE)} bajas enemigas` : ''}${bajasN ? `, ${fmt(bajasN)} bajas propias` : ''}`, bajasN || v.enemigo ? 'malo' : 'bueno', p);
  for (const t of caen.slice(0, 3)) aviso(t, v.enemigo || mias.has(t) ? 'malo' : 'bueno');
  if (m.nuclear && enemigo && !v.enemigo) {   // ¿quién responde? el atacado, si es potencia nuclear; si no, su aliado nuclear más fuerte con defensa automática
    const nuc = p => (SOB.get(p)?.cabezas_nucleares || 0) > 0 && !S.conquistas?.[p];
    const quien = nuc(pais) ? pais : [...aliadosDe(pais)].filter(([x, v]) => v === 3 && nuc(x) && x !== yo).sort((a, b) => power(SOB.get(b[0])) - power(SOB.get(a[0])))[0]?.[0];
    if (quien && !(S.represalias || []).some(r => r.pais === quien)) (S.represalias ??= []).push({ pais: quien, vence: ahora() + IAE.retraso_nuclear_h * 36e5 * (.6 + Math.random()) });
  }
  if (m.nuclear && !v.enemigo) {   // el mundo entero te condena; los aliados del atacado, mucho más
    const ali = enemigo ? aliadosDe(pais) : new Map();
    for (const x of SOB.keys()) if (x !== yo && !S.conquistas?.[x]) { const d = diplo(x); d.rel = Math.max(-100, d.rel - (x === pais ? 50 : ali.has(x) ? 40 : 20)); hecho(x, 'nuclear', pais || undefined); }
    aviso(`Has usado un arma nuclear${enemigo ? ` contra ${SOB.get(pais).nombre}` : ''}: el mundo entero te condena`, 'malo');
  }
  if (E.g.some(g => g.n <= 0)) { E.g = E.g.filter(g => g.n > 0); pintaOrdenes(); }
  snap();
}
// Explosión nuclear: destello, bola de fuego, hongo y onda expansiva (en la posición del impacto)
function hongo(p) {
  sfx('nuclear', { txt: 'Explosión nuclear', donde: { pos: A3(p) } });
  const fx = (src, ms, cls, retraso = 0) => setTimeout(() => {
    const el = document.createElement('div'); el.className = 'fx-e ' + cls; el.innerHTML = `<img src="${EF + src}.svg" alt="">`; el.style.display = 'none'; fxEl.appendChild(el);
    FX.push({ el, p0: p.clone(), p1: p.clone(), t0: performance.now(), dur: ms, exp: true });
  }, retraso);
  fx('51_destello_nuclear', 900, 'n1'); fx('54_onda_expansiva', 2600, 'n3', 200); fx('52_bola_fuego_nuclear', 1800, 'n2', 300); fx('53_hongo_nuclear', 9000, 'n4', 1200);
}
// Vuelo: el misil sube y baja en arco sobre la ruta más corta
// arcoVuelo: en(q) es el punto del suelo y alto(q) la distancia al centro del globo cuando lleva recorrida la parte q (0-1)
function arcoVuelo(v) {
  const a = V3(v.de), b = V3(v.a), ang = a.angleTo(b), eje = a.clone().cross(b).normalize();
  return { en: q => (ang > 1e-6 ? a.clone().applyAxisAngle(eje, ang * q) : a.clone()), alto: q => R + .35 + Math.sin(Math.PI * q) * Math.min(.35, ang * .5) * R };
}
const poolV = [], estelas = [];
function pintaVuelos() {
  const L = S.jugador ? S.vuelos || [] : [], t = ahora(), cam = camera.position.clone().normalize(), W = innerWidth, H = innerHeight; let n = 0;
  for (const v of L) {
    if (v.sale > t) continue;
    const { en, alto } = arcoVuelo(v), k = Math.min(1, (t - v.sale) / (v.llega - v.sale));
    const p = en(k); if (p.dot(cam) < .1) { const tr = estelas[n]; if (tr) tr.style.display = 'none'; continue; }
    const s = p.clone().multiplyScalar(alto(k)).project(camera), s2 = en(Math.min(1, k + .01)).multiplyScalar(alto(Math.min(1, k + .01))).project(camera);
    let el = poolV[n]; if (!el) { el = poolV[n] = document.createElement('div'); el.className = 'fx-m'; el.innerHTML = '<img alt="">'; fxEl.appendChild(el); }
    // estela: el recorrido hecho, del lanzador al misil, sobre el arco de vuelo
    const pts = []; for (let i = 0; i <= 28; i++) { const q = k * i / 28, w = en(q); if (w.dot(cam) < .05) continue; const s3 = w.multiplyScalar(alto(q)).project(camera); pts.push(`${((s3.x + 1) / 2 * W).toFixed(1)},${((1 - s3.y) / 2 * H).toFixed(1)}`); }
    const tr = estelas[n] ??= (() => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); $('estelas').appendChild(e); return e; })();
    tr.setAttribute('points', pts.join(' ')); tr.style.display = ''; tr.setAttribute('class', CU[v.k].misil.nuclear ? 'nuc' : '');
    if (el.firstChild.getAttribute('src') !== ICO[v.k].ico) el.firstChild.setAttribute('src', ICO[v.k].ico);   // el de su tipo
    n++; const x = (s.x + 1) / 2 * W, y = (1 - s.y) / 2 * H, rot = Math.atan2((1 - s2.y) / 2 * H - y, (s2.x + 1) / 2 * W - x) * 180 / Math.PI + 90;
    el.style.display = ''; el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${rot}deg)`;
  }
  for (let i = n; i < estelas.length; i++) estelas[i].style.display = 'none';
  for (; n < poolV.length; n++) poolV[n].style.display = 'none';
}
// Zonas arrasadas por armas nucleares: quedan marcadas en el mapa
const poolZ = [];
function pintaZonas(W, H, cam) {
  let n = 0;
  for (const z of S.impactos || []) {
    const w = V3(z.pos).multiplyScalar(R + .3); if (w.x * cam.x + w.y * cam.y + w.z * cam.z < .15 * R) continue;
    let el = poolZ[n]; if (!el) { el = poolZ[n] = document.createElement('div'); el.className = 'zona'; el.innerHTML = `<img src="${EF}56_zona_arrasada.webp" alt="">`; danosEl.appendChild(el); }
    n++; const v = w.project(camera); el.title = `Zona arrasada por un arma nuclear (${fmt(z.r)} km)`;
    el.style.left = (v.x + 1) / 2 * W + 'px'; el.style.top = (1 - v.y) / 2 * H + 'px'; el.style.display = '';
  }
  for (; n < poolZ.length; n++) poolZ[n].style.display = 'none';
}

// --- Líneas de las órdenes en el globo: rutas de ataque (rojo), regreso (verde) y radios de defensa (azul) ---
const ordGeo = new THREE.BufferGeometry();
const ordLin = new THREE.LineSegments(ordGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .95 }));
ordLin.renderOrder = 10; scene.add(ordLin);
function pintaLineas() {
  const E = S.ejercito, pos = [], col = [], h = R + .25;
  const seg = (a, b, k) => { pos.push(a.x * h, a.y * h, a.z * h, b.x * h, b.y * h, b.z * h); col.push(...k, ...k); };
  const arco = (a, b, k) => {
    const ang = a.angleTo(b), n = Math.max(2, Math.ceil(ang * 60)), eje = a.clone().cross(b).normalize();
    let prev = a.clone(); for (let i = 1; i <= n; i++) { const q = a.clone().applyAxisAngle(eje, ang * i / n); seg(prev, q, k); prev = q; }
  };
  const circ = (c, km, k) => {
    const e1 = new THREE.Vector3(0, 1, 0).cross(c).normalize(), e2 = c.clone().cross(e1), a = km / RT;
    let prev = null; for (let i = 0; i <= 72; i++) { const t = i / 72 * Math.PI * 2, q = c.clone().multiplyScalar(Math.cos(a)).add(e1.clone().multiplyScalar(Math.cos(t) * Math.sin(a))).add(e2.clone().multiplyScalar(Math.sin(t) * Math.sin(a))); if (prev) seg(prev, q, k); prev = q; }
  };
  const ROJO = [1, .27, .23], VERDE = [.19, .82, .35], AZUL = [.39, .82, 1], BLANCO = [1, .84, .04];
  if (E) for (const g of E.g) {
    const p = V3(g.pos);
    const fin = g.blanco && g.obj && ES_MAR(g.blanco.k) ? enAgua(g.obj) : null;   // un barco atacado en su puerto se pinta en el agua: la línea acaba en su icono
    const camino = k => { let a = p; for (const [i, b] of (g.ruta || []).entries()) { const q = V3(fin && i === g.ruta.length - 1 ? fin : b); arco(a, q, k); a = q; } return a; };
    if (g.alerta === 'va' && g.obj) { camino(AZUL); circ(V3(g.obj), 6, AZUL); }   // acude a defender el país
    else if ((g.estado === 'ruta' || g.estado === 'atacando') && g.obj) { camino(ROJO); circ(V3(fin || g.obj), 6, ROJO); }
    if (g.estado === 'mov' && g.obj) { camino(BLANCO); circ(V3(g.obj), 4, BLANCO); }
    if (g.estado === 'regreso') camino(VERDE);
    if (g.estado === 'defensa') circ(p, g.radio, AZUL); else if (ES_AA(g.k) && SEL.has(g.id)) circ(p, CU[g.k].alcance_km, AZUL);   // lo que protege una batería
    if (apuntando === 'atacar' && SEL.has(g.id) && ES_MISIL(g.k)) circ(p, CU[g.k].alcance_km, ROJO);
  }
  ordGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  ordGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  ordGeo.computeBoundingSphere();
}

// --- Pintado de las unidades (agrupadas en pantalla) y de las instalaciones dañadas ---
const unidadesEl = $('unidades'), danosEl = $('danos'), pool = [], poolD = [], poolE = [];
function enemigoEl() {
  const el = document.createElement('div'); el.className = 'ud enemigo';
  el.innerHTML = '<img alt=""><b>?</b><i class="hpb mal"><s></s></i><span class="mini"></span><span class="fl"></span>'; unidadesEl.appendChild(el); return el;
}
// Icono enemigo bajo el puntero: _en = { pais, k, ids, w } con las guarniciones que reúne; si no cabían y es uno solo para varios
// tipos, tipos = [[k, ids, pais]…]. Si hay otros pegados al más cercano (los barcos de un puerto sobre los tanques de su ciudad),
// se juntan sus tipos para poder elegir también los que quedan debajo
const aIcono = (el, cx, cy) => Math.hypot(parseFloat(el.style.left) - cx, parseFloat(el.style.top) - cy);
function enemigoEn(cx, cy) {
  const L = [];
  for (const el of poolE) if (el.style.display !== 'none') {
    const d = aIcono(el, cx, cy), dy = cy - parseFloat(el.style.top);   // la tira de tipos también cuenta, como en los tuyos: ahí suelen salir los submarinos
    if (d < 24 * KI || (el._mini && dy > 18 * KI && dy < (22 + 18 * (el._mf || 1)) * KI && Math.abs(cx - parseFloat(el.style.left)) < 38 * KI)) L.push([d, el]);
  }
  if (!L.length) return null;
  L.sort((a, b) => a[0] - b[0]);
  const [d, el] = L[0], x = parseFloat(el.style.left), y = parseFloat(el.style.top), J = L.filter(([, o]) => aIcono(o, x, y) < 16 * KI).map(([, o]) => o._en);
  if (J.length < 2) return { ...el._en, d };
  const T = new Map(); for (const en of J) for (const [k, ids, pais] of en.tipos || [[en.k, en.ids, en.pais]]) { const c = pais + k; T.set(c, [k, [...(T.get(c)?.[1] || []), ...ids], pais]); }
  const tipos = [...T.values()]; return { ...el._en, d, ids: tipos.flatMap(t => t[1]), tipos: tipos.length > 1 ? tipos : null };
}
// Lo mismo cuando puede haber un icono tuyo (u) encima: manda el más cercano y, si coinciden, el tuyo, salvo que ya esté seleccionado
function enemigoEncima(cx, cy, u, empate = true) {
  const en = enemigoEn(cx, cy); if (!en || !u) return en;
  const dif = aIcono(u, cx, cy) - en.d; if (Math.abs(dif) > 3) return dif > 0 ? en : null;
  return empate && SEL.size && (u._info || u._pila).det.every(d => SEL.has(d.id)) ? en : null;
}
// Iconos ya pintados (#unidades y #efectos): el aclarado, el contorno de color y la sombra eran filtros CSS que el navegador volvía a
// calcular en cada fotograma, y con 30 iconos ya frenaban el juego. Se hacen una vez por icono y color, en un lienzo. Hasta que está
// lista (o si el navegador no deja), se ve el SVG con los filtros CSS de siempre. El aspecto tiene que coincidir con «.ud img» en index.html
const PINTADOS = new Map(), ICO_PX = 224, ICO_MARGEN = 12;
// src: dibujo; caja: su tamaño en px CSS; luz y contraste; sombras: [dx, dy, desenfoque, color]…. Devuelve la imagen o null si aún no está
function pintado(clave, src, caja, luz, contraste, sombras, margen = ICO_MARGEN) {
  const hay = PINTADOS.get(clave); if (hay !== undefined) return hay;
  PINTADOS.set(clave, null);
  const im = new Image(); im.src = src;
  im.decode().then(async () => {
    const e = ICO_PX / (caja + 2 * margen), m = margen * e, l = caja * e, lienzo = () => { const c = document.createElement('canvas'); c.width = c.height = ICO_PX; return c; };
    let c = lienzo(), x = c.getContext('2d', { willReadFrequently: true }); const p = im.naturalWidth / im.naturalHeight || 1, w = l * Math.min(1, p), h = l * Math.min(1, 1 / p); x.drawImage(im, m + (l - w) / 2, m + (l - h) / 2, w, h);
    if (luz !== 1 || contraste !== 1) { const d = x.getImageData(0, 0, ICO_PX, ICO_PX), q = d.data; for (let i = 0; i < q.length; i++) if (i % 4 < 3) q[i] = (Math.min(255, q[i] * luz) - 127.5) * contraste + 127.5; x.putImageData(d, 0, 0); }
    for (const [dx, dy, r, color] of sombras) { const c2 = lienzo(), y = c2.getContext('2d'); y.shadowColor = color; y.shadowBlur = r * 2 * e; y.shadowOffsetX = dx * e; y.shadowOffsetY = dy * e; y.drawImage(c, 0, 0); c = c2; }
    const s = new Image(); s.src = c.toDataURL(); await s.decode(); PINTADOS.set(clave, s); dirty = true;
  }).catch(() => {});
  return null;
}
const CLAROS = /avion|portaaviones|crucero|destructor|fragata|corbeta|buque|anfibio|satelite/;   // ya son grises claros de origen: no se aclaran
const CONTORNO = [['sel', '#ffd60a'], ['enemigo', '#ff453a'], ['sat', '#64d2ff'], ['e-ruta', '#ff9f0a'], ['e-atacando', '#ff9f0a'], ['e-regreso', '#30d158'], ['e-defensa', '#64d2ff'], ['e-mov', '#ffe566']];
function ponIcono(el, k) {   // después de fijar las clases del icono: de ellas sale el color del contorno
  const [cl, color] = CONTORNO.find(([c]) => el.classList.contains(c)) || ['', 'rgba(255,255,255,.8)'], clave = k + '|' + cl; if (el._ico === clave) return;
  const ico = ICO[k].ico, s = pintado(clave, ico, 35, CLAROS.test(ico) ? .88 : 1.2, 1.12, cl === 'sel' ? [[0, 0, 1, color], [0, 0, 1.5, color], [0, 0, 6, color]] : [[0, 0, .7, color], [0, 0, .7, color], [0, 1, 3, 'rgba(0,0,0,.8)']]);
  const img = el.firstChild, src = s ? s.src : ico; if (el._ico0 !== src) { img.src = el._ico0 = src; img.classList.toggle('pin', !!s); img.dataset.k = k; } el._ico = s ? clave : '';
}
function unidadEl() {
  const el = document.createElement('div'); el.className = 'ud';
  el.innerHTML = '<img alt=""><b></b><i class="hpb"><s></s></i><span class="mini"></span><span class="fl"></span>'; unidadesEl.appendChild(el); return el;
}
// Tira bajo el icono agrupado: qué más hay dentro (uno de cada clase primero; el personal, al final). Sin ella, los aviones
// de una base quedaban escondidos detrás del icono de los soldados y no había forma de saber que estaban ahí (Miguel)
const MINI = 8, ORDEN_ICO = Object.keys(ICO);
function pintaMini(el, k, det) {
  const ks = k ? [...new Set(det.map(d => d.k))].filter(x => x !== k) : [], clave = ks.length ? k + '|' + ks.sort((a, b) => ORDEN_ICO.indexOf(a) - ORDEN_ICO.indexOf(b)).join() : '';
  if ((el._mini || '') === clave) return; el._mini = clave;
  const por = ['aire', 'tierra', 'mar', 'misiles'].map(d => ks.filter(x => DOM_DE[x] === d)), L = [];
  for (let i = 0; por.some(p => p[i]); i++) for (const p of por) if (p[i]) L.push(p[i]);
  L.push(...ks.filter(x => DOM_DE[x] === 'personal'));
  const n = L.length > MINI ? MINI - 1 : L.length;
  el._mf = Math.ceil((n + (L.length > n)) / 4);
  el.children[3].innerHTML = L.slice(0, n).map(x => `<img src="${ICO[x].ico}" alt="">`).join('') + (L.length > n ? `<i>+${L.length - n}</i>` : '');
}
function danoEl() {
  const el = document.createElement('div'); el.className = 'dn';
  el.innerHTML = '<img alt=""><i><s></s></i><b></b>'; danosEl.appendChild(el); return el;
}
// Instalaciones dañadas o destruidas: fuego o cráter y barra de vida, en su propia capa (#danos), debajo de las unidades.
// En una guerra larga son cientos: dibujos animados a la vez dejaban el juego a 2 imágenes por segundo, así que solo se animan
// si hay pocas marcas (DANO_ANIMA) y las que se pisan se agrupan en la más importante, con cuántas reúne. Como en las unidades, qué se
// agrupa depende solo del zoom: una marca sale si está a más de DANO_PX de todas las que pesan más
const DANO_PX = 26, DANO_ANIMA = 8; let DAN = { firma: '', L: [] };
function marcasDano() {
  const ids = Object.keys(S.danos || {}), firma = ZR + '|' + innerHeight + '|' + ids.join(); if (DAN.firma === firma) return DAN.L;
  const T = ids.map(id => ({ id, p: V3(S.danos[id].pos).normalize(), max: S.danos[id].max, n: 1 })).sort((a, b) => b.max - a.max || (a.id < b.id ? -1 : 1)), L = [], lim = (DANO_PX / ESC) ** 2;
  T.forEach((s, i) => {
    let m = lim, de = null; const { x, y, z } = s.p;
    for (let j = 0; j < i; j++) { const q = T[j].p, dx = q.x - x, d1 = dx * dx; if (d1 >= m) continue; const dy = q.y - y, dz = q.z - z, d = d1 + dy * dy + dz * dz; if (d < m) { m = d; de = T[j]; } }
    if (de) { s.lid = de.lid; s.lid.n++; } else { s.lid = s; L.push(s); }
  });
  DAN = { firma, L }; return L;
}
const pon = (el, x, y) => { x = Math.round(x * 2) / 2 + 'px'; y = Math.round(y * 2) / 2 + 'px'; if (el._x !== x) el.style.left = el._x = x; if (el._y !== y) el.style.top = el._y = y; if (el.style.display) el.style.display = ''; };
function pintaDanos(W, H, cam) {
  let n = 0; const L = marcasDano(), ext = L.length > DANO_ANIMA ? '.webp' : '.svg';
  for (const s of L) {
    const r = S.danos[s.id]; if (s.p.x * cam.x + s.p.y * cam.y + s.p.z * cam.z < .15) continue;
    const v = s.p.clone().multiplyScalar(R + .3).project(camera), x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
    if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
    const el = poolD[n] ??= danoEl(); n++; el._id = s.id;
    const src = EF + (r.hp <= 0 ? '45_crater_humeante' : '43_incendio_petroleo') + ext, w = Math.round(salud(r.hp, r.max)) + '%', num = s.n > 1 ? '+' + (s.n - 1) : '';
    if (el._src !== src) el.firstChild.src = el._src = src;
    if (el._w !== w) el.children[1].firstChild.style.width = el._w = w;
    if (el._num !== num) el.lastChild.textContent = el._num = num;
    pon(el, x, y);
  }
  for (; n < poolD.length; n++) if (poolD[n].style.display !== 'none') poolD[n].style.display = 'none';
}
const ponBandera = (el, pais) => { if (el._fl !== pais) { el._fl = pais; el.lastChild.textContent = bandera(pais); } };   // país al que pertenece
// Los aviones que atacan no se quedan quietos: vuelan en círculo sobre su objetivo, a la distancia de tiro a la que se
// pararon, una vuelta cada ORBITA_MS reales (en pausa, quietos). d._orb guarda el punto y el siguiente, para girar el icono
const ORBITAN = new Set(['aviones_combate']), ORBITA_MS = 9000;
let orbT = 0, orbPrev = 0, ORBITA = false;
function orbitaAvanza() { const ya = performance.now(); if (TJ && !TJ.pausa) orbT += Math.min(100, ya - (orbPrev || ya)); orbPrev = ya; ORBITA = false; }
const gira = () => { if (TJ && !TJ.pausa) ORBITA = true; };   // en pausa están quietos: no hay nada que repintar
// Patrulla: los grupos que defienden recorren en círculo el radio elegido, a su velocidad (una vuelta en 20 s reales como poco)
// Los barcos, solo por el agua: el mayor círculo que no toca tierra (0: ninguno, y se quedan en su sitio)
const R_MAR = new Map();
function radioMar(c, radio) {
  const k = c.x.toFixed(4) + ',' + c.y.toFixed(4) + ',' + c.z.toFixed(4) + ',' + radio; if (R_MAR.has(k)) return R_MAR.get(k);
  const e = new THREE.Vector3(0, 1, 0).cross(c).normalize(); let r = 0;
  for (const f of [1, .8, .6, .45, .3, .2, .1, .05]) {
    const km = radio * f, p = c.clone().applyAxisAngle(e, km / RT); if (km < 2) break;
    let agua = true; for (let i = 0; i < 48 && agua; i++) agua = idAt(...toUV(p.clone().applyAxisAngle(c, i * Math.PI / 24))).z !== 3;
    if (agua) { r = km; break; }
  }
  R_MAR.set(k, r); return r;
}
function patrulla(d) {
  if (d.estado !== 'defensa' || d.n <= 0 || !CU[d.k].velocidad_kmh || ES_AA(d.k)) { d._orb = null; return null; }
  const mar = ES_MAR(d.k), c = V3(mar ? enAgua(d.pos) : d.pos).normalize(), r = mar ? radioMar(c, d.radio || 2) : Math.max(2, d.radio || 2); if (!r) { d._orb = null; return null; }
  const e = new THREE.Vector3(0, 1, 0).cross(c).normalize(), p = c.clone().applyAxisAngle(e, r / RT);
  const w = Math.min(CU[d.k].velocidad_kmh / r, Math.PI * 2 / (20 * K_T / 36e5)), fase = ahora() / 36e5 * w + d.id * 1.7;
  d._orb = [p.clone().applyAxisAngle(c, fase), p.clone().applyAxisAngle(c, fase + .05)]; gira();
  return d._orb[0];
}
function orbita(d, ataca) {
  if (d.estado === 'defensa' && typeof d.id === 'number') return patrulla(d);
  if (!ataca || !ORBITAN.has(d.k) || !d.obj || d.n <= 0) { d._orb = null; return null; }
  const c = V3(d.obj).normalize(); let p = V3(d.pos).normalize();
  if (c.angleTo(p) < 8 / RT) { const e = new THREE.Vector3(0, 1, 0).cross(c).normalize(); p = c.clone().applyAxisAngle(e, 8 / RT); }   // encima del objetivo: radio mínimo de 8 km
  const fase = orbT / ORBITA_MS * Math.PI * 2 + (typeof d.id === 'number' ? d.id * 1.7 : 0);   // los enemigos del mismo tipo vuelan juntos
  d._orb = [p.clone().applyAxisAngle(c, fase), p.clone().applyAxisAngle(c, fase + .05)]; gira();
  return d._orb[0];
}
// Barcos y submarinos siempre sobre el agua: si su punto cae en tierra (un puerto en la costa), se dibujan en el agua más
// cercana (hasta 40 km). Se guarda por posición
const AGUA = new Map(), ES_MAR = k => !!CU[k] && medio(k) === 'mar';
function enAgua(pos) {
  const k = pos[0].toFixed(4) + ',' + pos[1].toFixed(4) + ',' + pos[2].toFixed(4); if (AGUA.has(k)) return AGUA.get(k);
  const p = V3(pos).normalize(); let r = pos;
  if (idAt(...toUV(p)).z === 3) {
    const e1 = new THREE.Vector3(0, 1, 0).cross(p).normalize(), e2 = p.clone().cross(e1);
    busca: for (const km of [2, 4, 7, 11, 16, 23, 31, 40]) for (let i = 0; i < 24; i++) {
      const a = km / RT, q = p.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, Math.cos(i * Math.PI / 12) * Math.sin(a)).addScaledVector(e2, Math.sin(i * Math.PI / 12) * Math.sin(a)).normalize();
      if (idAt(...toUV(q)).z !== 3) { r = A3(q); break busca; }
    }
  }
  AGUA.set(k, r); return r;
}
// --- Reparto de los iconos ---
// Cada sitio (una base, un puerto, un grupo en marcha) mide en su propio plano, en px del escalón de zoom: e hacia el este y n
// hacia el norte. Nada depende de dónde está la cámara, así que desplazar el mapa no cambia qué iconos hay (Miguel: aparecían y
// desaparecían)
function plano(s) {
  if (s.p) return s;
  s.p = V3(s.w).normalize(); s.e = new THREE.Vector3(0, 1, 0).cross(s.p).normalize(); s.n = s.p.clone().cross(s.e); return s;
}
const enSuelo = (s, x, y) => s.p.clone().addScaledVector(s.e, x / ESC).addScaledVector(s.n, -y / ESC).normalize();
const deQuien = (s, x, y) => idAt(...toUV(enSuelo(s, x, y)));
const separa2 = (a, b) => { if (a.p.dot(b.p) < .5) return null; const d = b.p.clone().sub(a.p); return [d.dot(a.e) * ESC, -d.dot(a.n) * ESC]; };   // px de a hasta b
// Funde los sitios que se pisarían. Un sitio tiene icono propio si está a más de un icono (bx × by px) de todos los que pesan más;
// si no, se une al mayor más cercano. Como las distancias solo crecen al acercar, un sitio que ya se ve nunca vuelve a esconderse.
// «parte»: dentro hay sitios que se separarán al acercar más
function funde(L, bx, by) {
  const f = escDe(ZMAX) / ESC * KI / ICO_MAX, out = [];
  L.sort((a, b) => b.peso - a.peso || (a.id < b.id ? -1 : 1)).forEach((s, i) => {
    plano(s); let d0 = Infinity, de = null;
    for (let j = 0; j < i; j++) { const v = separa2(L[j], s); if (!v) continue; const d = Math.max(Math.abs(v[0]) / bx, Math.abs(v[1]) / by); if (d < d0) { d0 = d; de = L[j]; } }
    if (d0 > 1) { s.lid = s; s.parte = false; out.push(s); return; }
    const l = s.lid = de.lid; if (d0 * f > 1) l.parte = true;
    for (const [k, c] of s.t) l.t.set(k, (l.t.get(k) || 0) + c);
    for (const [k, c] of s.res) l.res.set(k, (l.res.get(k) || 0) + c);
    for (const [k, x] of s.det) l.det.set(k, (l.det.get(k) || []).concat(x));
  });
  return out;
}
// Lo que ocupa un icono agrupado con su globo y su tira, y una fila desplegada, alrededor del punto (x, y) del sitio
const CAJA_X = () => 56 * KI + 16, CAJA_Y = () => 66 * KI + 17;
const cajaPila = ([x, y]) => ({ x0: x - CAJA_X() / 2, x1: x + CAJA_X() / 2, y0: y - 21 * KI - 17, y1: y + 45 * KI });
const cajaFilas = (L, [x, y]) => ({ x0: Math.min(...L.map(p => p[0])) + x - 26 * KI, x1: Math.max(...L.map(p => p[0])) + x + 26 * KI, y0: Math.min(...L.map(p => p[1])) + y - 21 * KI - 17, y1: Math.max(...L.map(p => p[1])) + y + 26 * KI });
const choca = (s, c, L) => L.some(o => { if (o === s) return false; const v = separa2(s, o); return v && c.x0 < v[0] + o.caja.x1 && v[0] + o.caja.x0 < c.x1 && c.y0 < v[1] + o.caja.y1 && v[1] + o.caja.y0 < c.y1; });
// ¿Y con el zoom completo? Una fila solo se abre si también cabrá al acercar más: si no, se vería y luego volvería a esconderse
const chocaria = (s, c, L) => { const f = escDe(ZMAX) / ESC, k = ICO_MAX / KI, b = cajaPila([0, 0]); return L.some(o => { if (o.lid === s.lid) return false; const v = separa2(s, o); return v && c.x0 * k < v[0] * f + b.x1 * k && v[0] * f + b.x0 * k < c.x1 * k && c.y0 * k < v[1] * f + b.y1 * k && v[1] * f + b.y0 * k < c.y1 * k; }); };
const solape = (s, c, L) => L.reduce((t, o) => { if (o === s) return t; const v = separa2(s, o); return v ? t + Math.max(0, Math.min(c.x1, v[0] + o.caja.x1) - Math.max(c.x0, v[0] + o.caja.x0)) * Math.max(0, Math.min(c.y1, v[1] + o.caja.y1) - Math.max(c.y0, v[1] + o.caja.y0)) : t; }, 0);   // px² que taparía
// Huecos (px desde el centro) de los iconos de un sitio en una formación: los tuyos, con el ancho de sus cifras; los enemigos, iguales
function huecosDe(s, fo) {
  s.fo = fo; const L = [];
  if (s.ene) { const ks = [...s.t.keys()], n = Math.ceil(ks.length / fo.c); return ks.map((k, i) => { const f = Math.floor(i / fo.c); return [(i % fo.c - (Math.min(fo.c, ks.length - f * fo.c) - 1) / 2) * PASO * fo.f, f * altoFila(fo) - arriba(fo, n)]; }); }
  s.filas = itemsDe(s); const y = -arriba(fo, s.filas.length);
  s.filas.forEach(({ r, w }, f) => { let x = -w / 2; for (const it of r) { it.x = x + it.w / 2; it.y = y + f * altoFila(fo); if (!it.vacio) L.push([it.x, it.y]); x += it.w; } });
  return L;
}
const uno = s => { const si = s.ene ? s.t.size < 2 : [...s.t].reduce((n, [, c]) => n + (c < GRUPO ? c : 1), 0) < 2; if (si) s.res.clear(); return si; };   // un icono y ninguno más: no hacen falta huecos
// ¿Caben los iconos? Cada uno tiene que caer dentro de su país (sus aguas no valen) o, si son barcos, enteros en el agua
function cabe(s, L, [dx, dy], dueno, mar) {
  for (const [x, y] of L) for (const [a, b] of mar ? BORDE : BORDE0) { const t = deQuien(s, x + dx + a * KI, y + dy + b * KI); if (mar ? t.z === 3 : t.z !== 3 || byId.get(t.o)?.jug !== dueno) return false; }
  return true;
}
const BORDE0 = [[0, 0]], BORDE = [[0, 0], [-11, 0], [11, 0], [0, -11], [0, 11]];
// Punto (hasta 28 px) de tierra de su país más cercano al sitio: un icono suelto de una ciudad de costa no debe quedar sobre el mar
function enSuSitio(s, dueno) {
  for (const r of [0, 6, 12, 18, 24, 28]) for (let i = 0; i < (r ? 12 : 1); i++) { const o = [Math.cos(i * Math.PI / 6) * r, Math.sin(i * Math.PI / 6) * r]; if (cabe(s, BORDE0, o, dueno)) return o; }
  return [0, 0];
}
// Lo mismo para la fila de un sitio, ahora y en los escalones de zoom que quedan: en una costa, los iconos crecen y podían dejar de caber
function cabraSiempre(s, H) {
  for (let i = Math.round(Math.log(ZE) / PASO_ZR), p1 = Math.round(Math.log(ZMAX) / PASO_ZR), z = ZE; i <= p1; z = zPaso(++i)) { const f = escDe(z) / ESC, k = kiDe(z) / KI / f; if (!cabe(s, H.map(p => [p[0] * k, p[1] * k]), [s.o[0] / f, s.o[1] / f], s.dueno)) return false; }
  return true;
}
// Sitios quietos en tierra: los iconos sueltos si quedan junto a su sitio, dentro de su país y sin pisar a otro; si no, un solo icono con la tira de lo que reúne
function colocaTierra(todos) {
  const L = funde(todos, CAJA_X(), CAJA_Y());
  for (const s of L) { s.dueno = byId.get(deQuien(s, 0, 0).o)?.jug ?? s.pais; s.o = enSuSitio(s, s.dueno); s.caja = cajaPila(s.o); s.pila = !uno(s); if (s.t.size > 5) s.caja.y1 += 17 * KI; }   // más de 4 tipos en la tira: dos líneas
  for (const s of L) {
    const H = huecosDe(s, FORMA); if (!s.pila || s.parte) continue;
    const c = cajaFilas(H, s.o); if (enLugar(H) && !choca(s, c, L) && !chocaria(s, c, todos) && cabraSiempre(s, H)) { s.pila = false; s.caja = c; }
  }
  return L;
}
// Baterías antiaéreas quietas: icono propio, con su número, junto a lo que protegen. Antes se fundían con cualquier base a menos de un
// icono (unos 90 km con el zoom completo) y no se veía dónde estaban (Miguel). Si su sitio está ocupado, se apartan muy poco (AA_PX);
// si no basta, van en la tira de su base: llevarlas a un hueco lejano engañaba sobre dónde están (Miguel). Devuelve las colocadas y las que no caben
const AA_PX = [8, 16, 24];
function colocaAA(todos, tierra) {
  const L = [], no = [];
  for (const s of todos) s.aa = true;
  for (const s of funde(todos, 30 * KI, 34 * KI)) {
    s.res.clear(); s.pila = false; s.dueno = byId.get(deQuien(s, 0, 0).o)?.jug ?? s.pais;
    let ang = 0, m = Infinity; const cerca = [...tierra, ...L].filter(o => { const v = separa2(s, o); if (!v) return false; const d = Math.hypot(...v); if (d < m && d < 200 * KI) { m = d; ang = d > 2 ? Math.atan2(-v[1], -v[0]) : 0; } return d < 520 * KI; });
    const H = huecosDe(s, FORMA), P = [[0, 0]];   // hacia el lado contrario al icono más cercano; si coinciden, a su derecha
    for (const r of AA_PX) for (let i = 0; i < 16; i++) { const g = ang + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 8; P.push([Math.cos(g) * r * KI, Math.sin(g) * r * KI]); }
    s.o = enLugar(H) && P.find(o => !choca(s, cajaFilas(H, o), cerca) && cabe(s, BORDE0, o, s.dueno));
    if (s.o) { s.caja = cajaFilas(H, s.o); L.push(s); } else no.push(s);
  }
  return [L, no];
}
// Barcos quietos: en el agua, pegados a su puerto (lo justo para no quedar en tierra y, si puede ser, no tapar la ciudad ni sus
// unidades; TOPE_MAR como mucho); juntos y, si no caben, apretados o un solo icono
const MAR_PX = [22, 30, 38, TOPE_MAR];
function colocaMar(todos, tierra, enTierra) {
  const L = funde(todos, CAJA_X(), CAJA_Y()), otros = [...enTierra, ...todos];
  for (const s of L) {
    const a = V3(s.agua).normalize().sub(s.p), ang = a.length() > 1e-5 ? Math.atan2(-a.dot(s.n), a.dot(s.e)) : 0, P = [];
    for (const r of s.puerto ? MAR_PX : [0, 12, 24, 36, TOPE_MAR]) for (let i = 0; i < (r ? 12 : 1); i++) { const g = ang + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 6; P.push([Math.cos(g) * r * KI, Math.sin(g) * r * KI]); }
    let moja = P.filter(o => cabe(s, BORDE, o, null, true)); if (!moja.length) moja = P.filter(o => cabe(s, BORDE0, o, null, true)); s.o = null;   // con agua alrededor, si la hay: en el borde se veían sobre la costa
    for (const fo of uno(s) ? [JUNTOS] : [JUNTOS, PRIETOS]) {
      const H = huecosDe(s, fo), solo = uno(s); s.o = !solo && s.parte ? null : moja.find(o => { const c = cajaFilas(H, o); return enLugar(H) && !choca(s, c, tierra) && (solo || !chocaria(s, c, otros)) && cabe(s, H, o, null, true); }) || null;
      if (s.o) { s.pila = false; s.caja = cajaFilas(H, s.o); break; }
    }
    if (!s.o) { s.pila = !uno(s); let m = Infinity; for (const o of moja) { const t = solape(s, cajaPila(o), tierra); if (t < m) { m = t; s.o = o; if (!t) break; } } s.o ||= [a.dot(s.e) * ESC, -a.dot(s.n) * ESC]; s.caja = cajaPila(s.o); }
  }
  for (const s of L) if (!s.pila && !uno(s) && choca(s, s.caja, L)) { s.pila = true; s.caja = cajaPila(s.o); }   // dos flotas vecinas que se pisarían
  return L;
}
// Grupos en marcha o patrullando: los barcos, siempre en el agua. Cada flota recuerda (FLOTA) su formación y lo que se aparta de la
// costa, para no dar saltos al avanzar: se aprieta al momento, pero solo se vuelve a abrir pasado segundo y medio
const FLOTA = new Map(), FORMAS = [JUNTOS, PRIETOS, null];
function colocaMarcha(L) {
  L = funde(L, JUNTAR_PX, JUNTAR_PX);
  for (const s of L) {
    s.o = [0, 0]; s.pila = false; const mar = [...s.t.keys()].every(ES_MAR); if (!mar) { huecosDe(s, FORMA); continue; }
    s.res.clear(); s.mar = true; const ya = performance.now(), m = FLOTA.get(s.id0) || { n: 0, o: [0, 0], t: ya }; FLOTA.set(s.id0, m);
    const P = [m.o, [0, 0]]; for (const r of [10, 20, 30]) for (let i = 0; i < 12; i++) P.push([Math.cos(i * Math.PI / 6) * r * KI, Math.sin(i * Math.PI / 6) * r * KI]);
    const busca = n => { if (!FORMAS[n]) return [0, 0]; const H = huecosDe(s, FORMAS[n]); return P.find(o => cabe(s, H, o, null, true)); };
    let n = m.n, o = busca(n);
    if (!o) { while (!(o = busca(++n))); m.t = ya; }
    else if (n && ya - m.t > 1500) { const o2 = busca(n - 1); if (o2) { n--; o = o2; m.t = ya; } else m.t = ya - 1000; }
    m.n = n; m.o = s.o = o; if (FORMAS[n]) huecosDe(s, FORMAS[n]); else s.pila = !uno(s);
    if (s.pila || !FORMAS[n]) { huecosDe(s, PRIETOS); s.pila = !uno(s); if (!cabe(s, BORDE0, s.o, null, true)) s.o = P.find(o => cabe(s, BORDE0, o, null, true)) || s.o; }
  }
  if (FLOTA.size > 400) FLOTA.clear();
  return L;
}
// Sitios a partir de los grupos: L = [grupo, posición, clave, fuera, puerto]. clave: '' quieto en tierra, 'mar' quieto en el agua; en
// marcha, su estado y su destino. Lo que está fuera de su base solo le guarda el hueco
function sitios(L, ene) {
  const M = new Map();
  for (const [d, w, clave, fuera, puerto, pais] of L) {
    const q = puerto || w, id = (pais || '') + clave + '|' + (clave && clave !== 'mar' ? d.id : q.map(x => x.toFixed(4)).join());
    let s = M.get(id); if (!s) M.set(id, s = { id, id0: d.id, clave, pais, ene, w: [...q], agua: w, puerto: !!puerto && angKm(V3(puerto), V3(d.base || d.pos)) < 1, peso: 0, t: new Map(), det: new Map(), res: new Map() });
    s.peso += ene ? 1 : (d.nMax || d.n) * CU[d.k].vida;   // las enemigas no se comparan por fuerza (niebla de guerra)
    if (fuera) { s.res.set(d.k, (s.res.get(d.k) || 0) + d.n); continue; }
    s.t.set(d.k, (s.t.get(d.k) || 0) + d.n); s.det.has(d.k) ? s.det.get(d.k).push(d) : s.det.set(d.k, [d]);
  }
  return [...M.values()].filter(s => s.t.size);
}
// Sitios quietos en tierra y, a su lado, las baterías. Las que no encuentran hueco (países pequeños, mapa alejado) van en el icono de
// su base. Para que al acercar no se vean y vuelvan a esconderse, una batería solo sale si también cabe en todos los escalones de zoom
// que quedan: AA_JUNTO guarda, de cada escalón, las que no, y se calcula desde el zoom completo hasta el actual si cambian los sitios
let AA_JUNTO = { firma: '', pasos: [] };
function repartoTierra(quietos, ene) {
  const reparte1 = conBase => {
    for (;;) {
      const suelta = p => ES_AA(p[0].k) && !conBase.has(p[0].id), P = new Map(), tierra = [], enTierra = [];
      for (const s of sitios(quietos.filter(p => !suelta(p)), ene)) { const k = (s.pais || '') + (s.clave || 't'); P.has(k) ? P.get(k).push(s) : P.set(k, [s]); }
      for (const [k, l] of P) if (!k.endsWith('mar')) { tierra.push(...colocaTierra(l)); enTierra.push(...l); }
      const [aa, no] = colocaAA(sitios(quietos.filter(suelta), ene), tierra);
      if (!no.length) return { P, tierra: [...tierra, ...aa], enTierra: [...enTierra, ...aa], conBase };
      for (const s of no) for (const d of [...s.det.values()].flat()) conBase.add(d.id);
    }
  };
  if (!quietos.some(p => ES_AA(p[0].k))) return reparte1(new Set());
  const firma = [innerWidth, innerHeight, ...quietos.map(([d, w, c, f]) => d.id + c + (f ? 'f' : '') + w.map(x => x.toFixed(4)))].join(), Z = AA_JUNTO.firma === firma ? AA_JUNTO.pasos : (AA_JUNTO = { firma, pasos: [] }).pasos;
  const p0 = Math.round(Math.log(ZMAX) / PASO_ZR), n = p0 - Math.round(Math.log(ZR) / PASO_ZR); let antes = new Set();
  for (let i = 0; i < n; i++) { if (!Z[i]) { ponEscala(zPaso(p0 - i)); Z[i] = reparte1(new Set(antes)).conBase; } antes = Z[i]; }
  ponEscala(ZR); const r = reparte1(new Set(antes)); Z[n] = r.conBase; return r;
}
// Reparto completo. Lo quieto solo se recalcula cuando cambia algo (zoom, tamaño de la ventana, unidades de cada sitio)
const REP = {};
function reparto(cual, L, dueno) {
  const quietos = L.filter(p => !p[2] || p[2] === 'mar'), firma = [ZR, innerWidth, innerHeight, ...quietos.map(([d, w, c, f, pt]) => d.id + ':' + d.n + c + (f ? 'f' : '') + (pt || w).map(x => x.toFixed(4)))].join(), m = REP[cual];
  if (!m || m.firma !== firma || m.dueno !== dueno) {
    const { P, tierra, enTierra } = repartoTierra(quietos, cual === 'ene'), mar = [];
    for (const [k, l] of P) if (k.endsWith('mar')) mar.push(...colocaMar(l, tierra, enTierra));
    for (const s of mar) s.mar = true; REP[cual] = { firma, dueno, L: [...tierra, ...mar] };
  }
  const P = new Map(); for (const s of sitios(L.filter(p => p[2] && p[2] !== 'mar'), cual === 'ene')) { const k = (s.pais || '') + s.clave; P.has(k) ? P.get(k).push(s) : P.set(k, [s]); }
  return [...REP[cual].L, ...[...P.values()].flatMap(colocaMarcha)];   // lo que se mueve, por encima
}
// Punto de pantalla de un hueco: los barcos, por su punto del agua (exacto aunque el globo se curve); lo demás, en px. null si no se ve
function puntoDe(s, x, y, W, H, cam, borde = 80) {
  const v = (s.mar ? enSuelo(s, x + s.o[0], y + s.o[1]) : s.p.clone()).multiplyScalar(R + .3); if (v.dot(cam) < .15 * R) return null;
  v.project(camera); const X = (v.x + 1) / 2 * W + (s.mar ? 0 : (x + s.o[0]) * KV), Y = (1 - v.y) / 2 * H + (s.mar ? 0 : (y + s.o[1]) * KV);
  return X < -borde || X > W + borde || Y < -borde || Y > H + borde ? null : [X, Y];
}
// Icono agrupado: cuando los de un sitio no caben, uno solo con el total. Al pulsarlo se seleccionan todos (y en el panel de
// órdenes se elige por tipo): antes solo acercaba el mapa y, con el zoom al máximo, no había forma de darles órdenes (Miguel)
function pintaPila(el, k, total, x, y, det, w) {
  // Si solo parte de lo que reúne está seleccionado (los aviones, por ejemplo), enseña eso
  const S1 = det.filter(d => SEL.has(d.id)), parte = S1.length > 0 && S1.length < det.length;
  if (parte) { const n = cuenta(S1); k = [...n].sort((a, b) => b[1] * CU[b[0]].vida - a[1] * CU[a[0]].vida)[0][0]; total = S1.reduce((s, d) => s + d.n, 0); }
  pintaMini(el, k, det);
  const img = el.firstChild; img.style.transform = '';
  el.children[1].textContent = corto(total); el.children[2].style.display = 'none';
  el.className = 'ud pila' + (S1.length ? ' sel' : ''); el._info = null; el._pila = { w, det, k };
  el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.display = '';
}
function abrePila(p) { const [lo, la] = uvToLonLat(...toUV(V3(p.w))); animateTo({ lon: lo, lat: la, zoom: Math.min(ZMAX, Math.max(S.zoom * 2.2, 5)) }); }
// Sonido corto al seleccionar, según el tipo (el de más unidades de la selección): sonar, bocina, reactor, rotor, motor, radio…
function sonidoSel() {
  const L = sel(); if (!L.length || !AC || S.sonido === false) return;
  const n = {}; for (const g of L) n[g.k] = (n[g.k] || 0) + g.n; const k = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  const t = AC.currentTime; if (t - (sonidoSel.t || -9) < .15) return; sonidoSel.t = t;
  const sal = AC.createGain(); sal.gain.value = .9; sal.connect(AC.destination);
  const osc = (tipo, f0, f1, ini, dur, v, filtro) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = tipo; o.frequency.setValueAtTime(f0, t + ini); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + ini + dur);
    g.gain.setValueAtTime(0, t + ini); g.gain.linearRampToValueAtTime(v, t + ini + .012); g.gain.exponentialRampToValueAtTime(.0008, t + ini + dur); let n2 = o.connect(g);
    if (filtro) { const fl = AC.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = filtro; n2 = g.connect(fl); } else n2 = g; n2.connect(sal); o.start(t + ini); o.stop(t + ini + dur + .05); return o; };
  const ruido = (ini, dur, v, tipo, f0, f1, am) => { const b = AC.createBuffer(1, Math.ceil(AC.sampleRate * dur), AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (am ? (Math.sin(i / AC.sampleRate * am * 2 * Math.PI) > 0 ? 1 : .15) : 1);
    const s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = b; fl.type = tipo; fl.frequency.setValueAtTime(f0, t + ini); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + ini + dur);
    g.gain.setValueAtTime(v, t + ini); g.gain.exponentialRampToValueAtTime(.0008, t + ini + dur); s.connect(fl).connect(g).connect(sal); s.start(t + ini); };
  if (k.startsWith('submarino')) { osc('sine', 1450, 0, 0, .9, .16); osc('sine', 1450, 0, .38, .7, .05); }                       // sonar: ping y eco
  else if (ES_MAR(k)) { osc('sawtooth', 110, 0, 0, .5, .09, 700); osc('sawtooth', 165, 0, 0, .5, .06, 700); }                       // bocina de barco
  else if (k === 'aviones_combate') ruido(0, .55, .22, 'bandpass', 700, 3200);                                                     // reactor
  else if (k === 'helicopteros_ataque') ruido(0, .55, .3, 'lowpass', 500, 400, 13);                                                // rotor
  else if (k === 'drones') { osc('sawtooth', 205, 235, 0, .5, .05, 1500); osc('sawtooth', 213, 247, 0, .5, .05, 1500); }             // zumbido
  else if (k === 'tanques') { osc('square', 46, 62, 0, .45, .07, 260); ruido(.05, .04, .25, 'highpass', 2500); }                   // motor y cadena
  else if (ES_MISIL(k)) [0, .09, .18].forEach((d, i) => osc('triangle', 650 + i * 280, 0, d, .07, .09));                            // armado
  else if (k === 'espias') [0, .08, .16].forEach((d, i) => osc('sine', 900, 0, d, i === 1 ? .09 : .035, .07));                     // morse
  else { ruido(0, .06, .12, 'highpass', 1800); osc('square', 1150, 0, .06, .08, .045, 2500); }                                      // radio: chasquido y pitido
}
// Vehículos en marcha o dando vueltas: grados que gira el icono (morro hacia arriba) hacia su rumbo en pantalla. Las tropas,
// vistas de lado, no giran
function rumbo(det, W, H) {
  if (!det.length || !GIRA.has(det[0].k)) return 0;
  const ang = (a, b) => { const pa = a.clone().multiplyScalar(R + .3).project(camera), pb = b.clone().multiplyScalar(R + .3).project(camera); return Math.atan2(-(pb.y - pa.y) * H, (pb.x - pa.x) * W) * 180 / Math.PI + 90; };
  const mv = det.find(d => d.ruta?.length && ['ruta', 'mov', 'regreso'].includes(d.estado) && !(d.sale > ahora())), orb = !mv && det.find(d => d._orb && !d._quieta)?._orb;
  if (orb) return ang(orb[0], orb[1]);
  if (!mv) return 0;
  const a = V3(mv.pos), b = V3(mv.ruta[0]), r = a.angleTo(b); return r > 1e-7 ? ang(a, a.clone().applyAxisAngle(a.clone().cross(b).normalize(), Math.min(r, .002))) : 0;
}
const S1sel = det => det.some(d => SEL.has(d.id));
function drawUnits(W, H, cam) {
  escalaIconos(); pintaBases(W, H, cam); pintaZonas(W, H, cam);
  let used = 0, usedE = 0;
  const E = ejercito();
  if (E) {
    pintaLineas();
    const puestos = [];
    orbitaAvanza();
    if (S.foco !== 'economia') for (const d of E.g) {   // (vista de economía: sin unidades)
      const o = orbita(d, d.estado === 'atacando'); if (S.uOff[d.k] || d.n <= 0) continue;
      // Una patrulla cuyo círculo no se distingue de su sitio a este zoom (menos de un icono de radio) se agrupa allí, sin dar vueltas
      d._quieta = !!o && d.estado === 'defensa' && o.angleTo(V3(ES_MAR(d.k) ? enAgua(d.pos) : d.pos).normalize()) * ESC < JUNTAR_PX;
      if (o && !d._quieta) { puestos.push([d, A3(o), 'orb' + d.id]); continue; }   // en ataque o patrullando
      const mar = ES_MAR(d.k), quieto = !enViaje(d);
      puestos.push([d, mar && quieto ? enAgua(d.pos) : d.pos, quieto ? (mar ? 'mar' : '') : d.estado + (d.obj || d.base).map(x => x.toFixed(4)), false, mar && quieto ? d.pos : null]);
      const c = casa(d); if (angKm(V3(d.pos), V3(c.pos)) > 1) puestos.push([d, mar ? enAgua(c.pos) : c.pos, mar ? 'mar' : '', true, mar ? c.pos : null]);
    }
    for (const g of reparto('mio', puestos, E)) {
      if (g.pila) {
        const c = puntoDe(g, 0, 0, W, H, cam); if (!c) continue;
        const det = [...g.det.values()].flat(), k = [...g.t.entries()].sort((a, b) => b[1] * CU[b[0]].vida - a[1] * CU[a[0]].vida)[0][0];   // el tipo con más fuerza (vida total)
        const el = pool[used] ??= unidadEl(); used++; ponBandera(el, E.pais); pintaPila(el, k, det.reduce((s, d) => s + d.n, 0), c[0], c[1], det, g.w); el.classList.toggle('mar', !!g.mar);
        const gi = rumbo(det.filter(d => d.k === el._pila.k), W, H); if (gi) el.firstChild.style.transform = `rotate(${gi.toFixed(1)}deg)`; if (g.clave && g.clave !== 'mar' && !S1sel(det)) el.classList.add('e-' + det[0].estado);
        ponIcono(el, el._pila.k);
        continue;
      }
      g.filas.forEach(({ r }) => {
        for (const it of r) {
          const c = !it.vacio && puntoDe(g, it.x, it.y, W, H, cam); if (!c) continue;
          const el = pool[used] ??= unidadEl(); used++;
          const img = el.firstChild;
          ponBandera(el, E.pais);
          el.children[1].textContent = it.badge;   // globo con la cifra (después van la minibarra de vida y la bandera)
          const giro = rumbo(it.info.det, W, H);
          img.style.transform = giro ? `rotate(${giro.toFixed(1)}deg)` : '';
          const gs = it.info.det, est = gs.every(d => d.estado === gs[0].estado) ? gs[0].estado : 'mixto';
          el._info = it.info; el._pila = null; pintaMini(el);
          el.className = 'ud e-' + est + (g.fo === PRIETOS && it !== g.filas[0].r[0] ? ' sinfl' : '') + (gs.every(d => SEL.has(d.id)) ? ' sel' : ''); ponIcono(el, it.k);
          const hp = gs.reduce((s, d) => s + d.hp, 0), hm = gs.reduce((s, d) => s + vidaRef(d), 0), pc = salud(hp, hm);
          const hb = el.children[2]; hb.style.display = CON_ESTADO.has(it.k) || pc < 99.5 || est === 'atacando' ? '' : 'none';
          hb.firstChild.style.width = pc + '%'; hb.className = 'hpb ' + colorSalud(pc);
          el.style.left = c[0] + 'px'; el.style.top = c[1] + 'px'; el.style.display = '';
        }
      });
    }
    // Tropas enemigas a la vista de alguna unidad tuya: se ve qué hay, no cuántos (eso requiere espionaje)
    const ve = miradas(), vistos = [], fijos = new Set([BLANCO, ...E.g.map(g => g.blanco)].flatMap(b => b?.ids || []));   // fijos: los que atacan tus grupos, con retícula
    if (S.foco !== 'economia') for (const [pais, L] of Object.entries(S.enemigos || {})) for (const e of L) {
      if (e.hp <= 0) continue; const anda = e.estado === 'mov' || e.estado === 'regreso', marE = ES_MAR(e.k) && !anda, pe = orbita(e, e.estado === 'combate') || V3(marE ? enAgua(e.pos) : e.pos);
      if (!ve(pais, pe)) continue;
      vistos.push([e, A3(pe), e._orb ? 'orb' + e.k : marE ? 'mar' : anda ? e.estado + (e.estado === 'mov' ? e.obj : e.base).map(x => x.toFixed(4)) : '', false, marE && !e._orb ? e.pos : null, pais]);
    }
    for (const c of reparto('ene', vistos, S.enemigos)) {
      const ks = [...c.t.keys()], ids = k => c.det.get(k).map(e => e.id), pinta = (k, x, y, en) => {
        const el = poolE[usedE] ??= enemigoEl(); usedE++; ponIcono(el, k);
        el._en = en; ponBandera(el, c.pais); el.classList.toggle('pila', !!en.tipos); el.classList.toggle('fijado', en.ids.some(i => fijos.has(i)));
        el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.display = ''; return el;
      };
      if (c.pila) {   // un solo icono con la tira de tipos, sin cifras (niebla de guerra)
        const p = puntoDe(c, 0, 0, W, H, cam, 60); if (!p) continue;
        const k = ks.sort((a, b) => ORDEN_ICO.indexOf(a) - ORDEN_ICO.indexOf(b))[0], el = pinta(k, p[0], p[1], { pais: c.pais, k, ids: ks.flatMap(ids), tipos: ks.map(t => [t, ids(t), c.pais]), w: c.w });
        el.children[2].style.display = 'none'; pintaMini(el, k, ks.map(k => ({ k }))); continue;
      }
      const P = huecosDe(c, c.fo);   // en filas, como las tuyas
      for (const [i, k] of ks.entries()) {
        const p = puntoDe(c, ...P[i], W, H, cam, 60); if (!p) continue;
        const el = pinta(k, p[0], p[1], { pais: c.pais, k, ids: ids(k), w: c.w }), G = c.det.get(k), pc = salud(G.reduce((s, e) => s + e.hp, 0), G.reduce((s, e) => s + (e.nMax || e.n) * CU[k].vida, 0));
        pintaMini(el); el.children[2].style.display = pc < 99.5 ? '' : 'none'; el.children[2].firstChild.style.width = pc + '%';
      }
    }
    pintaDanos(W, H, cam);
  }
  for (let i = used; i < pool.length; i++) pool[i].style.display = 'none';
  if (!E) for (const el of poolD) el.style.display = 'none';
  for (let i = usedE; i < poolE.length; i++) poolE[i].style.display = 'none';
}

// --- Selección y panel de órdenes ---
const SING = { efectivos_activos: 'Efectivo en activo', reservistas: 'Reservista', paramilitares: 'Paramilitar', espias: 'Espía', tanques: 'Tanque', aviones_combate: 'Avión de combate', helicopteros_ataque: 'Helicóptero de ataque', drones: 'Dron de ataque', portaaviones: 'Portaaviones',
  cruceros: 'Crucero', destructores: 'Destructor', fragatas: 'Fragata', corbetas: 'Corbeta', buques_anfibios: 'Buque anfibio',
  submarinos_nucleares: 'Submarino nuclear', submarinos_convencionales: 'Submarino convencional',
  baterias_antiaereas: 'Batería de misiles antiaéreos', srbm: 'Misil de corto alcance', srbm_racimo: 'Misil de corto alcance con submuniciones', antisubmarinos: 'Misil antisubmarino', mrbm: 'Misil de medio alcance', irbm: 'Misil de largo alcance',
  nuclear_tactico: 'Misil nuclear táctico', nuclear_medio: 'Misil nuclear de medio alcance', cabezas_nucleares: 'Misil nuclear intercontinental', termonuclear: 'Misil termonuclear' };
const nomU = (k, c) => c === 1 ? SING[k] : ICO[k].nom;
function unidadEn(cx, cy) { // icono bajo el puntero (no captan eventos para no estorbar al arrastre del globo)
  let best = null, bd = Infinity;
  for (const el of pool) {
    if (el.style.display === 'none' || !(el._info || el._pila)) continue;
    const dx = cx - parseFloat(el.style.left), dy = cy - parseFloat(el.style.top), d = Math.hypot(dx, dy);
    const m = el._pila && el._mini;   // la tira de tipos también cuenta
    if (Math.abs(dx) > (m && dy > 18 * KI ? 38 : 24) * KI || dy > (m ? 22 + 18 * (el._mf || 1) : 24) * KI || dy < -(el.children[1].textContent ? 21 * KI + 17 : 24 * KI)) continue;   // el globo de la cifra también cuenta
    if (d < bd) { bd = d; best = el; }
  }
  return best;
}
const cuenta = L => { const n = new Map(); for (const g of L) n.set(g.k, (n.get(g.k) || 0) + g.n); return n; };   // unidades por tipo
function seleccionar(el, sumar) {
  const ids = (el._info || el._pila).det.map(d => d.id);
  if (!sumar) { SEL = new Set(ids); BLANCO = null; }
  else if (ids.every(i => SEL.has(i))) ids.forEach(i => SEL.delete(i));
  else ids.forEach(i => SEL.add(i));
  CANT = 0; apuntar(false); pintaOrdenes(); dirty = true; sonidoSel();
}
// Pantalla táctil (móvil o tableta): sin ratón ni teclado; cambia gestos, textos y ayuda
const TACTIL = matchMedia('(pointer: coarse)').matches;
const vibra = p => { if (TACTIL && S.vibra !== false) navigator.vibrate?.(p); };
const sel = () => (S.ejercito?.g || []).filter(g => SEL.has(g.id) && g.n > 0);
let CANT = 0; // unidades que recibirán la próxima orden (0 = todas)
// Grupos guardados: Ctrl + número guarda la selección; el número la recupera y, pulsado otra vez, la centra en el mapa
let grupoUlt = { n: 0, t: 0 };
function grupoTecla(n, guardar) {
  S.grupos ??= {};
  if (guardar) { if (!SEL.size) return aviso('Selecciona antes las unidades que quieres guardar'); S.grupos[n] = [...SEL]; aviso(`Grupo ${n} guardado: ${sel().reduce((s, g) => s + g.n, 0)} unidades`); snap(); return; }
  const vivos = new Set((S.ejercito?.g || []).filter(g => g.n > 0).map(g => g.id)), ids = (S.grupos[n] || []).filter(i => vivos.has(i));
  if (!ids.length) return aviso(`El grupo ${n} está vacío: guárdalo con Ctrl + ${n}`);
  const ya = performance.now(); SEL = new Set(ids); CANT = 0; apuntar(false); pintaOrdenes(); dirty = true; sonidoSel();
  if (grupoUlt.n === n && ya - grupoUlt.t < 700) centraEn(sel());
  grupoUlt = { n, t: ya };
}
const dondeEsta = g => (g._orb ? g._orb[0].clone() : V3(g.pos)).normalize();
function centraEn(L) {   // centra el mapa en unos grupos
  if (!L.length) return; const c = L.reduce((s, g) => s.add(dondeEsta(g)), new THREE.Vector3()).normalize(), [lo, la] = uvToLonLat(...toUV(c));
  verEn(lo, la, Math.max(S.zoom, 7));
}
// Encuadra unos grupos: todos a la vista en la zona libre del mapa. Si están repartidos por medio mundo, donde haya más unidades
function encuadra(L) {
  if (!L.length) return;
  const P = L.map(g => [dondeEsta(g), g.n]), LEJOS = deg(20), junto = p => P.filter(([q]) => q.angleTo(p) < LEJOS), peso = l => l.reduce((s, [, n]) => s + n, 0);
  const J = P.map(([p]) => junto(p)).reduce((a, b) => peso(b) > peso(a) ? b : a);
  const c = J.reduce((s, [p]) => s.add(p), new THREE.Vector3()).normalize(), r = Math.max(...J.map(([p]) => p.angleTo(c))), [lo, la] = uvToLonLat(...toUV(c));
  const z = zonaLibre(); if (r < 1e-3) return verEn(lo, la, Math.max(S.zoom, 7), z);
  const px = Math.max(60, Math.min(z.x1, z.y1 - z.y0) / 2 - 40), a = r * R / px * innerHeight / 2 / Math.tan(deg(FOV / 2));   // altura a la que el radio ocupa esos píxeles
  verEn(lo, la, Math.max(1.2, Math.min(9, (fitDist() - R) / a)), z);
}
// Duración en tiempo de juego, legible («15 min», «5 h», «2 días»), con lo que tarda en tiempo real
const durJ = h => h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 36 ? `${Math.round(h)} h` : `${fmt(h / 24, h < 240 ? 1 : 0)} días`;
const durR = h => { const s = h * SEG_POR_HORA; return s < 90 ? `${Math.max(1, Math.round(s))} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${fmt(s / 3600, 1)} h`; };
const dur = h => `${durJ(h)} · ${durR(h)} reales`;
// Viaje: km que faltan, horas de preparación pendientes y llegada estimada
function viaje(g, destino, para = 0) {
  const km = Math.max(0, (g.ruta?.length ? kmRuta(g.pos, g.ruta) : angKm(V3(g.pos), V3(destino))) - para), c = CU[g.k], t = ahora();
  const prep = g.sale > t ? (g.sale - t) / 36e5 : 0, h = prep + km / c.velocidad_kmh;
  return `${prep ? `preparando salida (${dur(prep)}) · ` : TJ.pausa && g.sale >= t ? 'sale al reanudar · ' : ''}${fmt(km)} km · llega en ${dur(h)}`;
}
const ESTADO = {
  base: g => `En base · ${g.lugar}${g.origen ? ` (su base: ${g.origen.lugar})` : ''}`, espera: g => g.objNom ? `En posición en ${g.objNom}` : 'En posición',
  ruta: g => g.alerta ? `Acude a defender ${g.objNom} · ${viaje(g, g.obj, Math.max(1, CU[g.k].alcance_km * .8))}` : `${g.blanco ? 'A por' : 'Hacia'} ${g.objNom} · ${viaje(g, g.obj, Math.max(1, CU[g.k].alcance_km * .8))}`,
  mov: g => `${g.alerta ? 'De vuelta a su puesto' : `Hacia ${g.objNom}`} · ${viaje(g, g.obj)}`,
  atacando: g => `${g.alerta ? 'Defendiendo' : 'Atacando'} ${g.objNom}`, regreso: g => `${g.tras ? 'Trasladándose' : g.origen ? 'A repostar' : 'Volviendo'} a ${g.lugar} · ${viaje(g, g.base)}`,
  defensa: g => `Defendiendo un radio de ${fmt(g.radio)} km`, oculto: () => 'Oculto de espías y satélites',
};
const ficha = $('ficha');
function listaOrdenes(L) {
  return L.slice(0, 8).map(g => {
    const conEst = CON_ESTADO.has(g.k), max = conEst ? vidaRef(g) : g.n * CU[g.k].vida, danado = g.hp < g.n * CU[g.k].vida - .5;
    const perd = g.nMax > g.n ? ` · ${fmt(g.nMax - g.n)} ${g.nMax - g.n === 1 ? 'destruida' : 'destruidas'}` : '';
    const nota = perd + (danado ? (!MECANICO(g.k) ? ' · heridos' : CU[g.k].repara_base ? (g.estado === 'base' ? ' · reparando' : ' · se reparan en su base') : ahora() - (g.ult || 0) < 864e5 ? ' · reparación en espera' : ' · reparando') : '');
    const c = CU[g.k], mmax = c.municion ? g.n * c.municion : 0;
    const mun = mmax ? ` · munición ${fmt(Math.floor(g.mun))}/${fmt(mmax)}${g.estado === 'base' && g.mun < mmax ? ' (rearmando)' : ''}` : '';
    return `<li><img src="${ICO[g.k].ico}" alt=""><div><b>${esc(nomU(g.k, g.n))} · ${fmt(g.n)}${esc(nota)}</b><span>${esc(ESTADO[g.estado](g) + mun)}</span>
      ${conEst ? `<div class="dos"><small>Vida</small>${barraSalud(g.hp, max)}<small>Munición</small>${barraSalud(g.mun, mmax)}</div>` : barraSalud(g.hp, max)}</div><em>${fmt(Math.round(g.hp))} / ${fmt(max)} pv</em></li>`;
  }).join('')
    + (L.length > 8 ? `<li class="mas">y ${L.length - 8} grupos más</li>` : '');
}
// Selección de varios tipos: botones para quedarse con uno solo (TIPO) o volver a todos. CONJ guarda la selección completa
let TIPO = null, CONJ = new Set();
const conjunto = () => (S.ejercito?.g || []).filter(g => CONJ.has(g.id) && g.n > 0);
function tiposPanel() {
  const n = cuenta(conjunto()); if (n.size < 2) return '';
  return `<div class="tipos" role="group" aria-label="Elegir por tipo"><button data-tipo="" aria-pressed="${!TIPO}">Todos</button>${[...n].map(([k, c]) => `<button data-tipo="${k}" aria-pressed="${TIPO === k}" title="${esc(ICO[k].nom)}"><img src="${ICO[k].ico}" alt=""><span>${esc(ICO[k].nom)}</span><b>${corto(c)}</b></button>`).join('')}</div>`;
}
// soloLista: refresco periódico sin tocar los controles (para no interrumpir si se está moviendo una barra)
function pintaOrdenes(soloLista) {
  const L = sel();
  if (!L.length) { ficha.hidden = true; VOLVER = false; BLANCO = null; if (apuntando !== 'construir') apuntar(false); return; }
  if (!TIPO || !L.every(g => g.k === TIPO && CONJ.has(g.id))) { TIPO = null; CONJ = new Set(L.map(g => g.id)); }
  const tipos = [...new Set(L.map(g => g.k))], total = L.reduce((s, g) => s + g.n, 0);
  if (!CANT || CANT > total) CANT = total;
  const titulo = tipos.length === 1 ? `${nomU(tipos[0], total)} · ${fmt(total)}` : `${L.length} grupos · ${fmt(total)} unidades`;
  if (soloLista && !ficha.hidden && ficha.querySelector('.og')) {
    ficha.querySelector('.og').innerHTML = listaOrdenes(L); ficha.querySelector('.fi-cab b').textContent = titulo;
    const nt = cuenta(conjunto()); for (const b of ficha.querySelectorAll('.tipos [data-tipo]:not([data-tipo=""])')) { const c = nt.get(b.dataset.tipo) || 0; b.lastChild.textContent = corto(c); b.disabled = !c; }
    const r = ficha.querySelector('[data-cant]'), nn = ficha.querySelector('[data-cantn]'), tt = ficha.querySelector('.cant b');
    if (r && +r.max !== total) { r.max = nn.max = total; r.value = nn.value = CANT; tt.textContent = 'de ' + fmt(total); }
    return;
  }
  const todosOcultos = L.every(g => g.estado === 'oculto'), defiende = L.find(g => g.estado === 'defensa' && !ES_AA(g.k));
  const radio = defiende ? defiende.radio : (S.radioDef || 100);
  const misiles = L.some(g => ES_MISIL(g.k)), soloMisiles = L.every(g => ES_MISIL(g.k)), soloAA = L.every(g => ES_AA(g.k));
  const sinAtaque = [...new Set(L.filter(g => !CU[g.k].ataque && !ES_MISIL(g.k)).map(g => ICO[g.k].nom))];
  const toca = TACTIL ? 'Toca' : 'Pulsa';
  const nota = apuntando === 'atacar' && L.every(g => SOLO_SUB(g.k)) ? `${toca} un submarino enemigo que tengas a la vista: el círculo rojo es el alcance${TACTIL ? '' : ' · Esc para cancelar'}.`
    : apuntando === 'atacar' && misiles ? (TACTIL ? 'Toca en el mapa el objetivo del misil: el círculo rojo es su alcance.' : 'Pulsa en el mapa el objetivo del misil: el círculo rojo es su alcance · Esc para cancelar.')
    : apuntando === 'atacar' ? (TACTIL ? 'Toca la unidad enemiga o el punto del mapa que quieres atacar.' : 'Pulsa la unidad enemiga o el punto del mapa que quieres atacar (clic izquierdo o derecho) · Esc para cancelar.')
    : apuntando === 'mover' ? (TACTIL ? 'Toca en el mapa el destino.' : 'Pulsa en el mapa (clic izquierdo o derecho) el destino · Esc para cancelar.')
    : BLANCO ? `Elige cuántas van y ${toca.toLowerCase()} «${soloMisiles ? 'Lanzar' : 'Atacar'}»: irán a por ese blanco y solo le dispararán a él.`
    : soloAA ? 'Disparan solas a los misiles, cazas y helicópteros enemigos que entran en su círculo azul; en marcha, no. Colócalas junto a lo que quieras proteger: cuantas más cubran un sitio, más difícil es que caiga un misil. Se rearman en su base.'
    : sinAtaque.length ? `${sinAtaque.join(', ')} no combaten: no irán al ataque (sí pueden moverse).`   : TACTIL ? 'Mantén pulsado el mapa para moverlas allí (o toca «Mover» y el destino). Tropas y tanques van por carretera; barcos, por mar.' : 'Clic derecho en el mapa para moverlas allí. Tropas y tanques van por carretera; barcos, por mar. pv = puntos de vida; lo mecánico se repara un 20 % al día (los aviones, un 50 % en su base) y lo que llega al 0 % queda destruido.';
  ficha.innerHTML = `${CERRAR}<div class="fi-cab"><img src="${ICO[tipos[0]].ico}" alt=""><div><b>${esc(titulo)}</b><span>${TACTIL ? (L.length === 1 ? 'Mantén pulsado otro grupo para añadirlo' : 'Mantén pulsado un grupo para añadirlo o quitarlo') : L.length === 1 ? 'Grupo seleccionado' : 'Pulsa con ⇧ o ⌘ para añadir o quitar grupos'}</span></div></div>
    ${BLANCO ? `<div class="fija"><img src="${ICO[BLANCO.k].ico}" alt=""><span>Blanco<b>${esc(ICO[BLANCO.k].nom)} de ${esc(SOB.get(BLANCO.pais)?.nombre || '')}</b></span><button data-suelta aria-label="Quitar el blanco">✕</button></div>` : ''}
    ${tiposPanel()}<ul class="og">${listaOrdenes(L)}</ul>
    <label class="cant"><span>Unidades que actúan</span><input type="range" min="1" max="${total}" step="1" value="${CANT}" data-cant>
      <input type="number" min="1" max="${total}" value="${CANT}" data-cantn aria-label="Número de unidades"><b>de ${fmt(total)}</b></label>
    <div class="acc5">
      <button class="${apuntando === 'mover' ? 'pri' : 'sec'}" data-o="mover">Mover</button>
      <button class="${apuntando === 'atacar' || BLANCO ? 'pri' : 'sec'}" data-o="atacar">${soloMisiles ? 'Lanzar' : 'Atacar'}</button>
      <button class="sec" data-o="defensa">Defender</button>
      <button class="sec" data-o="oculto">${todosOcultos ? 'Dejar de ocultar' : 'Ocultar'}</button>
      <button class="${VOLVER ? 'pri' : 'sec'}" data-o="base">Volver a base…</button>
    </div>
    ${VOLVER ? panelVolver(L) : ''}
    ${soloAA ? '' : `<label class="radio"><span>Radio de defensa</span><input type="range" min="0" max="3" step="0.01" value="${Math.log10(radio)}" data-radio><b>${fmt(radio)} km</b></label>`}
    <p class="note" id="ordNota">${nota}</p>`;
  ficha.hidden = false; ficha.classList.toggle('apunta', !!apuntando && MOVIL.matches);
  if (apuntando && MOVIL.matches) ficha.insertAdjacentHTML('beforeend', '<button class="sec fi-cancela" data-cancela>Cancelar</button>');
}
// Opciones de «Volver a base»: la más cercana, la de origen o un traslado a otra
function panelVolver(L) {
  const g = L[0], uno = L.length === 1, cer = uno && masCercanas(g)[0], c = casa(g), km = p => fmt(angKm(V3(g.pos), V3(p))) + ' km';
  const doms = [...new Set(L.map(g => DOM_DE[g.k]))], comunes = doms.map(misBases).reduce((a, b) => a.filter(x => b.some(y => y.id === x.id)));
  const op = masCercanas(g, comunes).filter(([d, b]) => !uno || angKm(V3(c.pos), V3(b.pos)) >= 1).slice(0, 60);
  return `<div class="vb"><button class="sec" data-vb="cercana">La más cercana<small>${cer ? `${esc(cer[1].nombre)} · ${fmt(cer[0])} km` : 'cada grupo a la suya'}</small></button>
      <button class="sec" data-vb="origen">Base de origen<small>${uno ? `${esc(c.lugar)} · ${km(c.pos)}` : 'cada grupo a la suya'}</small></button></div>
    <label class="vb-l"><span>Trasladar a otra base</span><select data-tras><option value="">${op.length ? 'Elige su nueva base…' : 'Sin bases en común'}</option>${op.map(([d, b]) => `<option value="${b.id}">${esc(b.nombre)} · ${fmt(d)} km</option>`).join('')}</select></label>
    <label class="vb-l"><span>Sin munición, volver a</span><select data-vuelta>${[['origen', 'la base de origen'], ['cercana', 'la base más cercana']].map(([v, t]) => `<option value="${v}" ${(g.vuelta || S.vuelta || 'origen') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
}
ficha.addEventListener('change', e => {
  const t = e.target;
  if ('tras' in t.dataset && t.value) { const b = [...new Set(sel().map(g => DOM_DE[g.k]))].flatMap(misBases).find(b => b.id === t.value); if (b) volverABase(b); }
  if ('vuelta' in t.dataset) { for (const g of sel()) g.vuelta = t.value; S.vuelta = t.value; snap(); }
});
function apuntar(modo) { apuntando = modo || false; if (apuntando !== 'construir') CONSTR = null; pintaObra(); canvas.classList.toggle('apunta', !!apuntando); if (!apuntando) ficha.classList.remove('apunta'); }
// Nombre de un punto: la ciudad de ese país más cercana a menos de 80 km, o el país / las aguas
function nombreLugar(p) {
  const o = byId.get(idAt(...toUV(p)).o), pais = o && SOB.get(o.jug)?.nombre; let best = null, bd = 80;
  for (const c of CIU.ciudades) { const d = angKm(p, toXYZ(c[0], c[1]).normalize()); if (d < bd && (!pais || byId.get(terrCiudad(c))?.jug === o.jug)) { bd = d; best = c[2]; } }   // si no, un punto de Francia salía como «Andorra la Vieja (Francia)»
  return best ? `${best}${pais ? ' (' + pais + ')' : ''}` : pais || 'aguas internacionales';
}
// Separa «cant» unidades de los grupos elegidos (en proporción a su tamaño): la parte separada es un grupo nuevo
// que recibe la orden; el resto se queda como estaba. Devuelve los grupos que actúan.
function separa(L, cant) {
  for (const g of L) delete g._orig;   // de una división anterior: si no, la orden buscaría la ruta del grupo de entonces
  const total = L.reduce((s, g) => s + g.n, 0); if (cant >= total) return L;
  const E = S.ejercito, r = reparte(cant, L.map(g => ({ peso: g.n }))), out = [];
  L.forEach((g, i) => {
    const c = Math.min(r[i], g.n); if (!c) return;
    if (c === g.n) { out.push(g); return; }
    const hp = g.hp * c / g.n, ng = { ...g, _orig: g.id, id: ++E.sig, n: c, nMax: c, hp, mun: g.mun != null ? g.mun * c / g.n : undefined, pos: [...g.pos], base: [...g.base], obj: g.obj && [...g.obj], _cerca: null, _sob: null };
    g.n -= c; g.nMax = Math.max(g.n, g.nMax - c); g.hp -= hp; if (ng.mun != null) g.mun -= ng.mun; E.g.push(ng); out.push(ng);
  });
  return out;
}
// Tropas enemigas (de países en guerra contigo) cerca de un punto: en tu territorio solo se puede atacar a ellas
// (el más cercano; con «visto», solo los que tienes a la vista)
function enemigoCerca(p, km = Math.max(12, 260 / S.zoom), visto = false, vale = null) {
  let r = null; const ve = visto && miradas();
  for (const pais in S.guerra || {}) if (!rendido(pais)) for (const e of guarnicion(pais)) {
    if (e.hp <= 0 || (vale && !vale(e))) continue; const q = V3(e._orb ? A3(e._orb[0]) : e.pos), d = angKm(q, p);
    if (d <= km && (!ve || ve(pais, q))) { km = d; r = e; }
  }
  return r;
}
// --- Blancos concretos: atacar a una unidad enemiga (un barco, unos tanques, un pelotón), no a un punto del mapa (Miguel) ---
// g.blanco = { pais, k, ids, id, lugar, ya }: ids son las guarniciones o refuerzos que reunía el icono pulsado; id, a por cuál va
// ahora (el más cercano); ya, si ha llegado a tiro. El grupo va hacia él, lo persigue si se mueve mientras lo tenga a la vista y
// solo le dispara a él. Al destruirlo, los barcos y las tropas se quedan en posición; los aviones y helicópteros, y lo que aún iba
// de camino, vuelven a su base (los que se quedaban sobrevolando territorio enemigo caían bajo el fuego de los refuerzos).
let BLANCO = null;   // elegido en la ficha del enemigo, a falta de pulsar «Atacar» en el panel de órdenes
const alcanceDe = g => Math.max(CU[g.k].alcance_km, 1) + 5;
const eficaz = (k, kb) => CU[k].ataque > 0 ? CU[k].contra[CU[kb].clase] || 0 : 0;   // 0: no puede hacerle daño
const minus = s => s.replace(/^\p{Lu}(?!\p{Lu})/u, c => c.toLowerCase());
const nomBlanco = b => `${minus(ICO[b.k].nom)} de ${SOB.get(b.pais)?.nombre || 'otro país'}`;   // siempre en plural: la cifra no se sabe
const sitioDe = (pais, p) => nombreLugar(p).replace(` (${SOB.get(pais)?.nombre})`, '');
const enBlanco = (b, p) => `${nomBlanco(b)} en ${sitioDe(b.pais, p)}`;
const blancoDe = g => g.estado === 'atacando' ? g.blanco : null;
const vivosDe = b => S.conquistas?.[b.pais] || rendido(b.pais) ? [] : guarnicion(b.pais).filter(e => e.hp > 0 && b.ids.includes(e.id));
const cercano = (L, p) => L.reduce((a, e) => { const d = angKm(p, V3(e.pos)); return !a || d < a[0] ? [d, e] : a; }, null)?.[1];
// Si una guarnición fijada se divide para enviar refuerzos (o se reúne al volver), lo nuevo también es el blanco
function heredaBlanco(de, a) { for (const b of [BLANCO, ...(S.ejercito?.g || []).map(g => g.blanco), ...(S.vuelos || []).map(v => v.blanco)]) if (b?.ids.includes(de) && !b.ids.includes(a)) b.ids.push(a); }
// Lo que ves de los demás países: lo que tiene a la vista alguna de tus unidades y lo que hay bajo tus satélites
function miradas() {
  const ojos = (S.ejercito?.g || []).filter(g => g.n > 0 && VISION(g.k) > 0).map(g => [V3(g.pos).normalize(), Math.cos(Math.min(Math.PI, VISION(g.k) / RT))]), sat = new Set((S.sats || []).filter(s => s.activo).map(s => s.pais));
  return (pais, p) => sat.has(pais) || ojos.some(([o, c]) => o.dot(p) >= c);   // p, vector unitario
}
// Ruta hasta quedar a tiro del blanco: si el camino acaba demasiado lejos (un barco y unos tanques tierra adentro), no vale
function rutaBlanco(g, e) {
  const r = rutaPara(g, [...e.pos]); if (!r.ruta) return r;
  const d = angKm(V3(r.ruta.at(-1) || g.pos), V3(e.pos));
  return d > alcanceDe(g) ? { motivo: `no pueden acercarse a menos de ${fmt(d)} km y alcanzan ${fmt(CU[g.k].alcance_km)} km` } : r;
}
function sueltaBlanco(g) {   // deja el ataque: en su base si aún no había salido; si no, en posición donde esté
  const b = g.blanco; delete g.blanco;
  g.ruta = null; g.estado = angKm(V3(g.pos), V3(g.base)) < 1 ? 'base' : 'espera'; if (b) { g.obj = null; g.objNom = b.ya ? b.lugar : ''; }
  dirty = true;
}
function terminaBlanco(g) {   // misión acabada: true si vuelve a su base
  const vuelve = medio(g.k) === 'aire' || (g.estado === 'ruta' && !g.blanco.ya); sueltaBlanco(g);
  const v = vuelve && g.estado !== 'base' && eligeBase(g, g.vuelta || S.vuelta || 'origen'); if (v) rumboABase(g, v, false);
  return !!v;
}
function sigueBlancos(E, t) {   // cada paso: ¿sigue vivo?, ¿se ha movido?, ¿lo tenemos a tiro?
  let ve = null, calculada = false; const caidos = new Map();
  for (const g of E.g) {
    const b = g.blanco; if (!b || g.n <= 0) continue;
    if (g.estado !== 'ruta' && g.estado !== 'atacando') { delete g.blanco; continue; }
    const vivos = vivosDe(b), p = V3(g.pos);
    if (!vivos.length) {
      const clave = b.pais + b.k + b.lugar, c = caidos.get(clave) || { b, nom: g.objNom, pos: g.obj, vuelven: new Set() };
      if (terminaBlanco(g)) c.vuelven.add(ICO[g.k].nom);
      if (!rendido(b.pais) && !S.conquistas?.[b.pais]) caidos.set(clave, c);
      continue;
    }
    const e = vivos.find(x => x.id === b.id) || cercano(vivos, p), c = CU[g.k], pe = V3(e.pos); b.id = e.id;
    if (g.estado === 'atacando' ? angKm(p, pe) <= alcanceDe(g) : angKm(V3(g.obj), pe) <= Math.max(2, c.alcance_km * .15)) continue;
    // Se ha movido (o toca el siguiente). Lo que está quieto en su base se sabe dónde está; lo demás hay que verlo
    if (e.estado && e.estado !== 'base' && !(ve ??= miradas())(b.pais, pe)) {
      if (g.estado === 'atacando') { aviso(`${ICO[g.k].nom} (${fmt(g.n)}) pierden de vista su blanco: ${g.objNom}`, 'malo', g.pos); terminaBlanco(g); pintaOrdenes(); }
      continue;   // de camino, sigue hasta donde lo vio por última vez
    }
    // Por tierra y mar la ruta cuesta calcularla: una por paso y, para cada grupo, cada segundo y medio como mucho
    const ya = performance.now(); if (medio(g.k) !== 'aire') { if (calculada || ya - (g._seg || -1e9) < 1500) continue; calculada = true; g._seg = ya; }
    const r = rutaBlanco(g, e);
    if (!r.ruta) { aviso(`${ICO[g.k].nom} (${fmt(g.n)}) dejan de perseguir a ${g.objNom}: ${r.motivo}`, 'malo', g.pos); terminaBlanco(g); pintaOrdenes(); continue; }
    if (g.estado === 'atacando') { g.estado = 'ruta'; g.sale = t; }
    g.ruta = r.ruta.map(q => [...q]); g.obj = [...e.pos]; b.lugar = sitioDe(b.pais, pe); g._cerca = null; g._sob = null; dirty = true;
  }
  for (const { b, nom, pos, vuelven } of caidos.values()) {
    aviso(`Blanco destruido: ${nom} en ${b.lugar}${vuelven.size ? `. ${[...vuelven].join(', ')} vuelven a su base` : ''}`, 'bueno', { pos });
    pintaOrdenes(); snap();
  }
}
// --- Defensa del país: ante un ataque en tu territorio acuden solas todas las unidades que llegan (Miguel) ---
// Acude todo lo que no esté cumpliendo otra orden (en base, en posición, defendiendo o de vuelta de otra alerta), tenga al atacante
// dentro de su radio de acción (accion_km en combate.json, medido desde su puesto) y pueda dañarlo. Lo que ya lo tiene a tiro combate
// desde donde está. g.alerta: 'va' o 'vuelve'; g.aQuien, el atacante al que va; g.puesto, adonde vuelve si no estaba en su base.
// Lo oculto, las baterías antiaéreas y los misiles no se mueven. g.libre: le has dado una orden durante el ataque y manda la tuya
// hasta que acabe. S.alerta existe mientras dura el ataque.
const AVISTA_KM = 300, UTIL = .2;   // desde cuándo se sale al encuentro de lo que viene hacia tu país; eficacia mínima para acudir
let defT = 0, acuden = new Map(), acudenT = 0;
function quitaAlerta(g) { if (g.alerta) { delete g.alerta; delete g.aQuien; delete g.puesto; g._cerca = null; g._sob = null; } }
// Atacantes: fuerzas de países en guerra contigo dentro de tu territorio, atacándolo desde fuera o a punto de llegar
function atacantesPais(yo, t) {
  const mio = p => { const i = idAt(...toUV(p)); return (i.z === 3 || i.z === 1) && byId.get(i.o)?.jug === yo; }, L = [];
  for (const pais in S.guerra || {}) if (!rendido(pais) && !S.conquistas?.[pais]) for (const e of guarnicion(pais)) {
    if (!(e.hp > 0) || !enMarchaE(e) || (e.estado === 'mov' && e.sale > t)) continue;
    const p = V3(e.pos), o = e.obj && V3(e.obj);
    // a lo que viene de camino se le espera en el mar o en casa: no se entra a buscarlo en otro país
    if (mio(p) || (o && mio(o) && (e.estado === 'combate' || (angKm(p, o) <= AVISTA_KM && idAt(...toUV(p)).z !== 3)))) L.push([e, p]);
  }
  return L;
}
function defiendePais(E, t) {
  const ya = performance.now(); if (S.alerta && ya - defT < 100) return; defT = ya;
  const A = atacantesPais(E.pais, t);
  if (!A.length) {
    if (!S.alerta) return;
    let n = 0; for (const g of E.g) { delete g.libre; if (g.alerta === 'va' && g.n > 0) { vuelveDeAlerta(g, t); n++; } }
    delete S.alerta; acuden.clear(); dirty = true; pintaOrdenes(true);
    if (n) aviso(`Fin del ataque: ${n === 1 ? 'el grupo que acudió vuelve' : `los ${n} grupos que acudieron vuelven`} a su puesto`, 'bueno');
    return;
  }
  S.alerta ??= { ini: t }; S.alerta.sitio = sitioAtacado(A[0][0], E.pais); S.alerta.pos = A3(A[0][1]);
  let rutas = 0;
  for (const g of E.g) {
    const c = CU[g.k], va = g.alerta === 'va'; if (!(g.n > 0) || !c.accion_km || !c.ataque) continue;
    if (!va) {
      if (g.libre || !(g.alerta === 'vuelve' || ['base', 'espera', 'defensa'].includes(g.estado))) continue;
      if (g.mun != null && g.mun < g.n * c.municion * (g.estado === 'base' ? .5 : .25)) continue;   // primero se rearma
    }
    const p = V3(g.pos), desde = g.alerta ? V3(g.puesto?.pos || g.base) : p; let m = null, cerca = null;
    for (const [e, q] of A) {
      if (eficaz(g.k, e.k) < UTIL || g._no?.[e.id] > ya) continue;
      const d = angKm(p, q); if (d > alcanceDe(g) && angKm(desde, q) > c.accion_km) continue;
      if (!cerca || d < cerca[0]) cerca = [d, e, q]; if (va && e.id === g.aQuien) m = [d, e, q];
    }
    if (!cerca) { if (va) vuelveDeAlerta(g, t); continue; }
    if (cerca[0] <= alcanceDe(g)) {   // a tiro: en su puesto ya combate; de camino, se para a combatir
      if (enViaje(g) && (va || g.alerta) && cerca[0] <= Math.max(1, c.alcance_km)) { g.alerta = 'va'; g.aQuien = cerca[1].id; g.estado = 'atacando'; g.ruta = null; g.contra = null; g.obj = A3(cerca[2]); g.objNom = sitioAtacado(cerca[1], E.pais); g._cerca = null; dirty = true; }
      if (!va || g.estado === 'atacando') continue;
    }
    const [, e, q] = m || cerca, aire = medio(g.k) === 'aire';
    if (va && g.estado === 'ruta' && angKm(V3(g.obj), q) <= Math.max(2, c.alcance_km * .15)) continue;
    if (!aire) {   // las rutas por tierra y mar cuestan: unas pocas por paso y, para cada grupo, cada segundo y medio como mucho
      if ((rutas && performance.now() - ya > 6) || (va && ya - (g._seg || -1e9) < 1500)) continue; rutas++; g._seg = ya;
    }
    const r = rutaBlanco(g, e);
    if (!r.ruta || (!aire && kmRuta(g.pos, r.ruta) > c.accion_km * 1.6)) { (g._no ??= {})[e.id] = ya + 2e4; continue; }   // no llega (una isla, un rodeo enorme): lo vuelve a mirar en 20 s
    if (!va) {
      if (!g.alerta) { g.puesto = g.estado === 'base' ? null : { estado: g.estado, pos: [...g.pos], nom: g.objNom }; acuden.set(g.k, (acuden.get(g.k) || 0) + g.n); acudenT ||= ya; }
      g.sale = enViaje(g) ? t : t + prepara(g.k);
    } else if (g.estado === 'atacando') g.sale = t;
    delete g.blanco; g.contra = null; g.alerta = 'va'; g.aQuien = e.id; g.estado = 'ruta'; g.ruta = r.ruta.map(x => [...x]); g.obj = A3(q); g.objNom = sitioAtacado(e, E.pais); g._cerca = null; g._sob = null; dirty = true;
  }
  if (acuden.size && ya - acudenT > 1200) {   // un solo aviso con todo lo que sale; lo que se suma después, al registro
    const L = [...acuden].map(([k, n]) => `${fmt(n)} ${minus(nomU(k, n))}`), otra = S.alerta.dicho; acuden.clear(); acudenT = 0; S.alerta.dicho = true;
    aviso(`Acuden a defender ${sitioAtacado(A[0][0], E.pais)}: ${L.length > 1 ? L.slice(0, -1).join(', ') + ' y ' + L.at(-1) : L[0]}`, 'bueno', A[0][1], !!otra);
    pintaOrdenes(true); snap();
  }
}
// Nombre del sitio atacado: el objetivo del atacante si es tuyo; si no, donde está
function sitioAtacado(e, yo) {
  const o = e.obj && byId.get(idAt(...toUV(V3(e.obj))).o)?.jug === yo ? e.obj : e.pos, clave = o.map(x => x.toFixed(2)).join();
  if (e._zona?.[0] !== clave) e._zona = [clave, sitioDe(yo, V3(o))];
  return e._zona[1];
}
function vuelveDeAlerta(g, t) {   // a su base o, si estaba en posición o defendiendo una zona, allí
  const P = g.puesto, r = P && rutaPara(g, P.pos).ruta;
  if (r) { g.alerta = 'vuelve'; g.estado = 'mov'; g.ruta = r.map(x => [...x]); g.obj = [...P.pos]; g.objNom = P.nom; g.sale = t; delete g.aQuien; }
  else {
    const b = eligeBase(g, g.vuelta || S.vuelta || 'origen'); if (!b) { quitaAlerta(g); g.estado = 'espera'; g.ruta = null; return; }
    rumboABase(g, b, false, t); if (g.estado === 'regreso') g.alerta = 'vuelve';
  }
  g._cerca = null; g._sob = null; dirty = true;
}
function finAlerta(g) {   // ha llegado: como estaba antes del ataque, sin avisar de cada grupo
  const P = g.puesto; quitaAlerta(g); dirty = true;
  if (P) { g.estado = P.estado; g.pos = [...P.pos]; g.obj = null; g.objNom = P.nom; } else { g.estado = 'base'; g.pos = [...g.base]; reune(ejercito(), g); }
}
// Punto que se ataca al pulsar en (x, y): el de la ciudad o instalación que haya ahí, la ciudad principal si se pulsa el nombre de un
// territorio pequeño (en el mapa mide unos pocos píxeles), o el punto tal cual. contra: el país al que pertenece
const PEQUENO_KM2 = 6000;
function objetivoEn(x, y) {
  const uv = pickUV(x, y); if (!uv) return null;
  const inf = infraAt(x, y), id = inf && ID_DE.get(inf.it), i = id && id[0] !== 'n' ? instInfo(id) : null;
  if (i?.sob && i.sob !== S.jugador?.pais) return { p: toXYZ(i.u, i.v).normalize(), contra: i.sob, nom: `${i.nombre} (${SOB.get(i.sob)?.nombre || ''})` };
  const l = etiquetaEn(x, y);
  if (l && l.p.km2_tierra < PEQUENO_KM2) {
    const c = ciudadDe(l.p.id), e = c || (idAt(...l.p.etiqueta).o === l.p.id && l.p.etiqueta);
    if (e) return { p: toXYZ(e[0], e[1]).normalize(), contra: l.p.jug, nom: `${c ? c[2] : l.p.nombre} (${SOB.get(l.p.jug)?.nombre || ''})` };
  }
  return { p: toXYZ(...uv).normalize() };
}
// Capital (o mayor ciudad) de ese territorio, no de su soberano: el nombre «Gibraltar» lleva a Gibraltar, no a Londres
const ciudadDe = terr => { const L = CIU.ciudades.filter(c => terrCiudad(c) === terr); return L.find(c => c[4]) || L[0]; };
function atacaPunto(x, y) { const o = objetivoEn(x, y); if (o) { apuntando = 'atacar'; ordenar('objetivo', o.p, false, null, o); } }
function atacaBlanco(b) { if (SEL.size) { apuntando = 'atacar'; ordenar('objetivo', null, false, b); } }
// Pulsar un icono enemigo con unidades seleccionadas: van a por esa unidad. Si reúne varios tipos, primero se elige cuál
function atacaEnemigo(en, x, y) {
  if (!en || !SEL.size) return;
  if (en.tipos && sel().every(g => SOLO_SUB(g.k))) {   // solo antisubmarinos: si hay un único tipo de submarino, no hace falta preguntar
    const T = en.tipos.filter(([k]) => CU[k].clase === 'sub');
    if (T.length === 1) return atacaBlanco({ pais: T[0][2], k: T[0][0], ids: T[0][1] });
  }
  if (en.tipos) { apuntar(false); pintaOrdenes(); abrirEnemigo(en, x, y); } else atacaBlanco({ pais: en.pais, k: en.k, ids: en.ids });
}
// bl: { pais, k, ids } de la unidad enemiga que se ataca; sin él, se ataca el punto «extra» del mapa (sitio: { contra, nom } si ese
// punto es una ciudad o instalación). El país que se ataca es el que nombra la confirmación, y queda en g.contra
function ordenar(o, extra, conf, bl = null, sitio = null) {
  let L = sel(); if (!L.length) return;
  const paisDe = p => bl ? bl.pais : sitio?.contra || byId.get(idAt(...toUV(p)).o)?.jug;
  if (bl) {
    const e = cercano(vivosDe(bl), V3(L[0].pos)), n = SOB.get(bl.pais)?.nombre;
    const no = rendido(bl.pais) ? `${n} se ha rendido: sus tropas ya no combaten` : !e ? 'Ese blanco ya no existe' : S.diplo?.[bl.pais]?.estado === 'alianza' ? `${n} es tu aliado: rompe la alianza en Diplomacia antes de atacarlo` : '';
    if (no) { aviso(no, 'malo'); BLANCO = null; apuntar(false); pintaOrdenes(); return; }
    extra = V3(e.pos); apuntando = 'atacar';
  }
  if (o === 'objetivo' && apuntando === 'atacar' && !bl && L.some(g => ES_AA(g.k))) {   // las baterías antiaéreas no van contra un punto del mapa: no pueden dañar nada de tierra
    if (!conf) aviso('Las baterías antiaéreas solo disparan a lo que vuela: se quedan donde están', 'malo');
    L = L.filter(g => !ES_AA(g.k)); if (!L.length) { apuntar(false); pintaOrdenes(); return; }
  }
  if (o === 'objetivo' && apuntando === 'atacar' && !conf && !L.every(g => ES_MISIL(g.k))) {   // atacar a un país en paz es declararle la guerra
    const sob = paisDe(extra);
    if (sob && sob !== S.jugador.pais && SOB.has(sob) && !S.guerra?.[sob] && !S.conquistas?.[sob] && estadoDiplo(sob) !== 'alianza') {
      confirma(`Atacar a ${SOB.get(sob).nombre}`, `Estás en paz con ${esc(SOB.get(sob).nombre)}. Si atacas <b>entrarás en guerra</b>: empeorará tu relación con sus aliados, algunos podrían entrar en la guerra y otros te darán un ultimátum.`, 'Atacar')
        .then(si => { if (si) ordenar(o, extra, true, bl, sitio); else { apuntar(false); pintaOrdenes(); } });
      return;
    }
  }
  if (o === 'objetivo' && apuntando === 'atacar' && L.some(g => ES_MISIL(g.k))) {   // los misiles se lanzan; el resto ataca
    lanzar(L.filter(g => ES_MISIL(g.k)), extra, false, bl, sitio); L = L.filter(g => !ES_MISIL(g.k));
    if (!L.length) { apuntar(false); pintaOrdenes(); return; }
  }
  if (o === 'objetivo' && apuntando === 'atacar') {
    const sinMun = L.filter(g => g.mun != null && g.mun < 1);
    if (sinMun.length) aviso(`${sinMun.length === 1 ? 'Un grupo no tiene' : sinMun.length + ' grupos no tienen'} munición: se quedan rearmándose`, 'malo');
    L = L.filter(g => CU[g.k].ataque > 0 && !(g.mun != null && g.mun < 1));
    const inutil = bl ? [...new Set(L.filter(g => !eficaz(g.k, bl.k)).map(g => ICO[g.k].nom))] : [];
    if (inutil.length) {
      L = L.filter(g => eficaz(g.k, bl.k));
      aviso(`${inutil.join(', ')} no pueden dañar a ${nomBlanco(bl)}${L.length ? ': se quedan donde están' : `. Sirven: ${quienPuede(bl.k)}`}`, 'malo');
      if (!L.length) { apuntar(false); pintaOrdenes(); return; }
    }
  }
  if (!L.length) { aviso('Ninguna de las unidades elegidas puede atacar', 'malo'); apuntar(false); pintaOrdenes(); return; }
  if (o === 'objetivo' && !bl) {
    const p = extra, sob = paisDe(p);
    if (apuntando === 'atacar' && sob && sob === S.ejercito.pais && !enemigoCerca(p)) { aviso('En tu territorio solo puedes atacar tropas enemigas: no hay ninguna en ese punto', 'malo'); return; }
    if (apuntando === 'atacar' && sob && S.diplo?.[sob]?.estado === 'alianza') { aviso(`${SOB.get(sob).nombre} es tu aliado: rompe la alianza en Diplomacia antes de atacarlo`, 'malo'); return; }
  }
  // Las rutas se comprueban antes de dividir: un grupo sin ruta no se mueve ni se divide
  const motivos = new Set(), rutas = new Map(), metas = new Map(), vivos = bl && vivosDe(bl);   // metas: a cuál de los blancos va cada grupo
  const destino = o === 'objetivo' ? A3(extra) : null;
  // Mover a una de tus bases es trasladarse: pasa a ser la suya (el margen del clic depende del zoom)
  const tras = new Map(), margen = Math.max(6, Math.min(40, 220 / S.zoom));
  if (o === 'objetivo') L = L.filter(g => {
    if (apuntando !== 'atacar') { const c = masCercanas({ k: g.k, pos: destino })[0]; if (c && c[0] < margen) { const r = eligeBase(g, c[1]); if (r) { tras.set(g.id, r); return true; } } }
    const e = bl && cercano(vivos, V3(g.pos)), r = e ? rutaBlanco(g, e) : rutaPara(g, destino); if (e) metas.set(g.id, e);
    if (!r.ruta) { motivos.add(`${ICO[g.k].nom}: ${r.motivo}`); return false; }
    rutas.set(g.id, r.ruta); return true;
  });
  const cant = Math.min(CANT || Infinity, L.reduce((s, g) => s + g.n, 0));
  L = separa(L, cant);
  for (const g of L) { quitaAlerta(g); if (S.alerta) g.libre = true; }   // durante un ataque, lo que ordenas tú manda sobre la defensa automática
  const rutaDe = g => (rutas.get(g._orig ?? g.id) || []).map(p => [...p]);
  const enBase = g => angKm(V3(g.pos), V3(g.base)) < 1;
  // Preparación antes de salir, salvo que el grupo ya estuviera en marcha (cambiar de destino no lo detiene)
  const enMarcha = new Set(L.filter(enViaje).map(g => g.id));
  const sale = g => { if (!enMarcha.has(g.id)) g.sale = ahora() + prepara(g.k); };
  if (o === 'defensa' || o === 'oculto') for (const g of L) { delete g.blanco; delete g.contra; }
  if (o === 'defensa') for (const g of L) { g.estado = 'defensa'; g.radio = ES_AA(g.k) ? CU[g.k].alcance_km : S.radioDef || 100; g.obj = null; }
  if (o === 'oculto') { const todos = L.every(g => g.estado === 'oculto'); for (const g of L) { g.estado = todos ? (enBase(g) ? 'base' : 'espera') : 'oculto'; g.obj = null; } }
  if (o === 'objetivo') {
    const p = extra, nom = bl ? enBlanco(bl, p) : sitio?.nom || nombreLugar(p), ataque = apuntando === 'atacar';
    const salen = L;
    for (const g of salen) { const tr = tras.get(g._orig ?? g.id) || tras.get(g.id); if (tr) { rumboABase(g, { b: tr.b, ruta: tr.ruta.map(p => [...p]) }, true, PREP(g)); continue; } g.ruta = rutaDe(g); g.estado = ataque ? 'ruta' : 'mov'; g.obj = A3(p); g.objNom = nom; g._cerca = null; g._sob = null; sale(g); if (ataque) g.contra = paisDe(p) || null; else delete g.contra;
      const e = metas.get(g._orig ?? g.id); if (e) { g.obj = [...e.pos]; g.objNom = nomBlanco(bl); g.blanco = { pais: bl.pais, k: bl.k, ids: [...bl.ids], id: e.id, lugar: sitioDe(bl.pais, V3(e.pos)) }; } else delete g.blanco; }
    const u = salen.reduce((s, g) => s + g.n, 0);
    if (u) aviso(`${fmt(u)} ${u === 1 ? 'unidad sale' : 'unidades salen'} ${ataque ? 'a atacar' : 'hacia'} ${nom}${alReanudar()}${tras.size ? ` (nueva base: ${[...tras.values()][0].b.nombre})` : ''}`);
    apuntar(false);
  }
  for (const m of motivos) aviso(`Sin ruta · ${m}`, 'malo');
  SEL = new Set(L.map(g => g.id)); CANT = 0; BLANCO = null;   // la selección pasa a ser lo que ha recibido la orden
  pintaOrdenes(); dirty = true; snap();
}
ficha.addEventListener('click', e => {
  if (e.target.closest('.cerrar')) { SEL.clear(); pintaOrdenes(); dirty = true; return; }
  if (e.target.closest('[data-cancela]')) { apuntar(false); pintaOrdenes(); return; }
  const tp = e.target.closest('[data-tipo]');
  if (tp) { TIPO = tp.dataset.tipo || null; SEL = new Set(conjunto().filter(g => !TIPO || g.k === TIPO).map(g => g.id)); CANT = 0; apuntar(false); pintaOrdenes(); dirty = true; sonidoSel(); return; }
  if (e.target.closest('[data-suelta]')) { BLANCO = null; pintaOrdenes(); dirty = true; return; }
  const vb = e.target.closest('[data-vb]'); if (vb) { volverABase(vb.dataset.vb); return; }
  const b = e.target.closest('[data-o]'); if (!b) return;
  if (b.dataset.o === 'atacar' && BLANCO) return atacaBlanco(BLANCO);
  if (BLANCO) { BLANCO = null; dirty = true; }
  if (b.dataset.o === 'base') { VOLVER = !VOLVER; pintaOrdenes(); return; }
  if (b.dataset.o === 'atacar' || b.dataset.o === 'mover') { apuntar(apuntando === b.dataset.o ? false : b.dataset.o); pintaOrdenes(); return; }
  ordenar(b.dataset.o);
});
ficha.addEventListener('input', e => {
  const t = e.target;
  if ('radio' in t.dataset) {
    S.radioDef = Math.round(10 ** +t.value); t.nextElementSibling.textContent = fmt(S.radioDef) + ' km';
    for (const g of sel()) if (g.estado === 'defensa' && !ES_AA(g.k)) g.radio = S.radioDef;
    dirty = true;
  }
  if ('cant' in t.dataset || 'cantn' in t.dataset) {
    const max = +t.max; CANT = Math.max(1, Math.min(max, Math.round(+t.value || 1)));
    ficha.querySelector('[data-cant]').value = CANT; if ('cant' in t.dataset) ficha.querySelector('[data-cantn]').value = CANT;
  }
});
const cerrarFicha = () => {}; // el panel de órdenes sigue abierto al mover el mapa

// --- Ficha de una instalación: estado de salud con barra ---
const instF = $('instFicha'); let instId = null;
function instalacionEn(cx, cy) {   // marca de daño o punto de aeropuerto, puerto o central bajo el puntero
  let m = 18, id = null; for (const el of poolD) if (el.style.display !== 'none') { const d = aIcono(el, cx, cy); if (d < m) { m = d; id = el._id; } }
  if (id) return id;
  const inf = infraAt(cx, cy); return inf ? ID_DE.get(inf.it) || null : null;
}
// Ficha de una unidad enemiga: qué es, dónde está y cuáles de las tuyas pueden atacarla, de la que antes llega a la que más
// tarda. Nunca dice cuántas son (niebla de guerra). Al elegir una, queda seleccionada con el blanco puesto (BLANCO)
let ENE = null;
const fuerzasDe = en => en.tipos.some(t => t[2] !== en.pais) ? 'Fuerzas extranjeras' : `Fuerzas de ${SOB.get(en.pais)?.nombre || 'otro país'}`;
const ESTADO_E = { mov: 'en marcha', combate: 'en combate', regreso: 'de vuelta a su base' };
const quienPuede = kb => Object.keys(CU).filter(k => eficaz(k, kb) >= .2 || (SOLO_SUB(k) && misilVale(k, kb))).map(k => minus(ICO[k].nom)).join(', ');
function atacantes(b) {
  const vivos = vivosDe(b), L = []; let calculos = 0;
  if (!vivos.length) return L;
  const cand = (S.ejercito?.g || []).filter(g => g.n > 0 && !(g.mun != null && g.mun < 1)).map(g => {
    const c = CU[g.k], e = cercano(vivos, V3(g.pos)), km = angKm(V3(g.pos), V3(e.pos)), misil = c.misil && !c.misil.nuclear;   // los nucleares no se proponen: se eligen a mano
    if (misil ? km > c.alcance_km || enViaje(g) || !misilVale(g.k, b.k) : !eficaz(g.k, b.k)) return null;
    return { g, e, km, misil, h: misil ? Math.max(VUELO_MIN_H, km / c.misil.vuelo_kmh) : Math.max(0, km - c.alcance_km * .8) / c.velocidad_kmh };
  }).filter(Boolean).sort((a, b) => a.h - b.h);
  for (const x of cand) {   // cinco como mucho y dos de cada tipo, para que no salgan solo aviones
    if (L.length >= 5) break;
    if (L.filter(y => y.g.k === x.g.k).length >= 2) continue;
    if (!x.misil && medio(x.g.k) !== 'aire') {   // por tierra o por mar, solo si hay camino (con pocos cálculos: cuestan)
      if (calculos++ >= 6) continue;
      const r = rutaBlanco(x.g, x.e); if (!r.ruta) continue;
      x.km = kmRuta(x.g.pos, r.ruta); x.h = Math.max(0, x.km - CU[x.g.k].alcance_km * .8) / CU[x.g.k].velocidad_kmh;
    }
    x.h += prepara(x.g.k) / 36e5; L.push(x);
  }
  return L.sort((a, b) => a.h - b.h);
}
function pintaEnemigo() {
  const { pais, k, ids, tipos, w } = ENE, n = SOB.get(pais)?.nombre || '', cab = (t, s) => `${CERRAR}<b class="if-t">${esc(t)}</b><span class="if-s">${esc(s)}</span>`;
  if (tipos) {   // varios tipos (o países) en el mismo sitio: primero, cuál
    if (instF._ene === ENE && !instF.hidden) return;
    instF._ene = ENE;
    instF.innerHTML = cab(fuerzasDe(ENE), nombreLugar(V3(w))) + `<p class="if-n">${SEL.size ? '¿A cuál atacan las unidades seleccionadas?' : 'Elige un blanco:'}</p>
      <ul class="en-l">${tipos.map(([t, , p], i) => `<li><button data-ek="${i}"><img src="${ICO[t].ico}" alt=""><span><b>${esc(ICO[t].nom)}</b>${p !== pais || fuerzasDe(ENE) === 'Fuerzas extranjeras' ? `<i>${esc(SOB.get(p)?.nombre || '')}</i>` : ''}</span></button></li>`).join('')}</ul>
      ${S.zoom < ZMAX * .95 ? '<div class="acc"><button class="sec" data-acerca>Acercar el mapa</button></div>' : ''}`;
    instF.hidden = false; return;
  }
  const vivos = vivosDe({ pais, k, ids }), e = vivos[0];
  if (!e && !rendido(pais)) return cerrarInst();   // destruida (o conquistado su país) con la ficha abierta
  if (instF._ene === ENE && !instF.hidden) { const t = instF.querySelector('[data-est]'); if (t && e) t.textContent = ESTADO_E[e.estado] || 'en su base'; return; }   // refresco: sin tocar los botones
  instF._ene = ENE;
  if (rendido(pais)) instF.innerHTML = cab(`${ICO[k].nom} de ${n}`, 'Se ha rendido') + `<p class="if-n">Sus tropas ya no combaten. Al conquistar ${esc(n)}, las que quedan se unirán a tu ejército.</p>`;
  else {
    const ali = estadoDiplo(pais) === 'alianza', L = ali ? [] : atacantes({ pais, k, ids });
    const hp = vivos.reduce((s, e) => s + e.hp, 0), hm = vivos.reduce((s, e) => s + (e.nMax || e.n) * CU[k].vida, 0), pc = salud(hp, hm);
    instF.innerHTML = `${CERRAR}<b class="if-t">${esc(ICO[k].nom)} de ${esc(n)}</b><span class="if-s">${esc(sitioDe(pais, V3(e.pos)))} · <span data-est>${ESTADO_E[e.estado] || 'en su base'}</span></span>
      ${pc < 99.5 ? barraSalud(hp, hm) : ''}
      ${ali ? `<p class="if-n">${esc(n)} es tu aliado: rompe la alianza en Diplomacia antes de atacarlo.</p>`
        : L.length ? `<p class="if-n">${S.guerra?.[pais] ? '' : `Estás en paz con ${esc(n)}. `}Pueden atacarla:</p>
      <ul class="en-l">${L.map(x => `<li><button data-con="${x.g.id}"><img src="${ICO[x.g.k].ico}" alt=""><span><b>${esc(nomU(x.g.k, x.g.n))} · ${fmt(x.g.n)}</b><i>${esc(x.g.estado === 'base' ? x.g.lugar : ESTADO[x.g.estado](x.g).split(' · ')[0])}</i><i>a ${fmt(x.km)} km · ${x.h < .01 ? 'a tiro' : `llega en ${durJ(x.h)}`}${!x.misil && eficaz(x.g.k, k) < .2 ? ' · poco eficaz' : ''}</i></span></button></li>`).join('')}</ul>`
        : `<p class="if-n">Ninguna de tus unidades puede llegar hasta ella con munición. Sirven: ${esc(quienPuede(k))}.</p>`}`;
  }
  instF.hidden = false;
}
function abrirEnemigo(en, cx, cy) { tip.style.display = 'none'; ENE = { ...en }; instF._ene = null; abrirInst('*', cx, cy); }
function pintaInst() {
  if (!instId) { instF.hidden = true; return; }
  if (instId === '*') return pintaEnemigo();
  if (instId[0] === 'b') {
    const b = S.bases?.find(b => b.id === instId); if (!b) return cerrarInst();
    const L = ejercito().g.filter(g => g.n > 0 && g.estado === 'base' && angKm(V3(g.base), V3(b.pos)) < 1);
    instF.innerHTML = `${CERRAR}<b class="if-t">${esc(b.nombre)}</b><span class="if-s">Base militar · ${esc(SOB.get(b.pais)?.nombre || '')}${b.mar ? ' · con puerto' : ''}</span>
      ${b.ok ? `<p class="if-n">${L.length ? 'Unidades: ' + L.map(g => `${fmt(g.n)} ${esc(nomUds(g.k, g.n))}`).join(', ') : 'Sin unidades. Trae algunas con «Trasladar a otra base» o créalas aquí.'}</p><div class="acc"><button class="pri" data-crear="${b.id}">Crear unidades aquí</button></div>`
        : `<p class="if-n">En obras: lista en ${dur(Math.max(0, b.lista - ahora()) / 36e5)}</p>`}`;
    instF.hidden = false; return;
  }
  const nu = NU_DE.get(instId);
  if (instId[0] === 'n') {
    const pn = SOB.get(byId.get(idAt(nu.x, nu.y).o)?.jug)?.nombre;
    instF.innerHTML = `${CERRAR}<b class="if-t">${esc(nu.nombre)}</b><span class="if-s">${NU_NOM[nu.icono]}${pn ? ' · ' + esc(pn) : ''}</span><p class="if-n">${esc(nu.detalle)}</p>`;
    instF.hidden = false; return;
  }
  const cen = miCentral(instId);
  if (cen && !cen.ok) {
    instF.innerHTML = `${CERRAR}<b class="if-t">${esc(EN_NOM[cen.t])} de ${esc(cen.nombre)}</b><span class="if-s">En obras · ${esc(SOB.get(cen.pais)?.nombre || '')}</span><i class="pg"><s style="width:${progPedido({ t0: cen.ini, llega: cen.lista })}%"></s></i>
      <p class="if-n">${fmtMW(cen.mw)} · lista en ${dur(Math.max(0, cen.lista - ahora()) / 36e5)}</p>`;
    instF.hidden = false; return;
  }
  const inf = instInfo(instId), r = S.danos?.[instId], hp = r ? r.hp : inf.max, p = salud(hp, inf.max);
  const est = hp <= 0 ? 'Destruida: no se puede reparar' : !r ? 'Intacta'
    : ahora() - (r.ult || 0) < 864e5 ? 'Dañada · bajo ataque: la reparación empieza tras un día sin daños' : 'Dañada · reparándose un 20 % al día';
  const pais = inf.sob && SOB.get(inf.sob)?.nombre;
  instF.innerHTML = `${CERRAR}<b class="if-t">${esc(inf.nombre)}</b><span class="if-s">${esc(inf.tipo)}${pais ? ' · ' + esc(pais) : ''}</span>
    ${barraSalud(hp, inf.max)}<p class="if-n">${fmt(Math.max(0, Math.round(hp)))} / ${fmt(inf.max)} puntos de vida · ${esc(est)}</p>
    ${nu ? `<p class="if-n">${esc(nu.detalle)}</p>` : ''}
    ${instId[0] === 'e' ? `<p class="if-n">${fmtMW(PLANTS[+instId.slice(1)].mw)}${esMio(inf.sob) && hp > 0 ? ` · aporta ${musd(PLANTS[+instId.slice(1)].mw * hp / inf.max * ECO.usd_por_mw)} al año a tu presupuesto` : ''}</p>` : ''}
    ${inf.arma ? `<p class="if-n">Defensa antiaérea: ${fmt(inf.arma.ataque)} × ${inf.arma.disparos_dia} al día, ${inf.arma.alcance_km} km</p>` : ''}`;
  instF.hidden = false;
}
function abrirInst(id, cx, cy) {
  instId = id; pintaInst();
  if (instF.dataset.movido) return colocar(instF);   // el usuario la dejó en un sitio: se abre ahí
  instF.style.left = Math.max(14, Math.min(innerWidth - 274, cx + 14)) + 'px';
  instF.style.top = Math.max(70, Math.min(innerHeight - instF.offsetHeight - 14, cy + 14)) + 'px';
}
const cerrarInst = () => { instId = null; ENE = null; instF._ene = null; instF.hidden = true; };
instF.addEventListener('click', e => {
  if (e.target.closest('.cerrar') || !ENE) return;
  const con = e.target.closest('[data-con]'), ek = e.target.closest('[data-ek]')?.dataset.ek, { pais, k, ids, tipos, w } = ENE;
  if (con) {   // con esa unidad: queda seleccionada con el blanco puesto; falta decir cuántas van y «Atacar»
    cerrarInst(); SEL = new Set([+con.dataset.con]); CANT = 0; TIPO = null; BLANCO = { pais, k, ids: [...ids] }; apuntar(false); pintaOrdenes(); dirty = true; sonidoSel();
  } else if (ek) {
    const [t, L, p] = tipos[+ek], b = { pais: p, k: t, ids: L };
    if (SEL.size) { cerrarInst(); atacaBlanco(b); } else { ENE = { ...b, w }; instF._ene = null; pintaInst(); instF.style.top = Math.max(70, Math.min(innerHeight - instF.offsetHeight - 14, parseFloat(instF.style.top) || 70)) + 'px'; }
  } else if (e.target.closest('[data-acerca]')) { cerrarInst(); abrePila({ w }); }
});
instF.addEventListener('click', e => { if (e.target.closest('.cerrar')) return cerrarInst(); const c = e.target.closest('[data-crear]'); if (c) { abreTienda(c.dataset.crear); cerrarInst(); } });

const gruposDe = k => (S.ejercito?.g || []).filter(g => g.n > 0 && (!k || g.k === k));   // tus grupos vivos (de un tipo o todos)
const FZ_AB = new Set();   // tipos con la lista de sus grupos desplegada
const FLECHA = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function filasGr(L) {
  return L.map(g => `<li data-g="${g.id}" class="${SEL.has(g.id) ? 'sel' : ''}"><img src="${ICO[g.k].ico}" alt=""><span><b>${esc(nomU(g.k, g.n))} · ${fmt(g.n)}</b><i>${esc(ESTADO[g.estado] ? ESTADO[g.estado](g).split(' · ').slice(0, g.estado === 'base' ? 2 : 1).join(' · ') : g.lugar)}</i></span></li>`).join('');
}
function pintaFuerzas() {
  const n = S.jugador && SOB.get(S.jugador.pais);
  if (!n) { $('fuerzas').innerHTML = '<p class="note">Confirma tu país en «Nueva partida» para ver tus fuerzas armadas.</p>'; return; }
  const pw = power(n);
  const fuera = gruposDe().filter(g => g.estado !== 'base').sort((a, b) => a.k.localeCompare(b.k)), C = cuentas()?.hoy;
  const listaGr = fuera.length ? `<h4>Fuera de su base · ${fuera.length}</h4><ul class="fz-g">${filasGr(fuera.slice(0, 40))}</ul>${fuera.length > 40 ? `<p class="note">y ${fuera.length - 40} grupos más</p>` : ''}` : '';
  const cifra = k => DOM_DE[k] && C ? C[k] || 0 : activo(n, k), toca = TACTIL ? 'Toca' : 'Pulsa';   // las que tienes ahora: con lo comprado y sin lo perdido
  $('fuerzas').innerHTML = `<div class="fz-cab"><b>Fuerzas armadas de ${esc(n.nombre)}</b>
    <span>${n.gasto_militar_usd ? `Gasto en defensa: ${fmt(n.gasto_militar_usd / 1e9, 1)} mil M$${n.gasto_militar_pct_pib != null ? ` · ${fmt(n.gasto_militar_pct_pib, 1)} % del PIB` : ''}` : 'Sin dato de gasto en defensa'}</span>
    <div class="fz-pw"><div class="meter"><i style="width:${pw}%"></i></div><span>Poder ${pw}/100</span></div></div>
    ${ACTIVOS.map(([grupo, lista]) => {
      const tiene = lista.filter(([k]) => cifra(k) > 0 || activo(n, k) > 0);
      return tiene.length ? `<h4>${grupo}</h4><ul>${tiene.map(([k, nom, ico]) => {
        if (!DOM_DE[k]) return `<li class="fz-t"><span class="fz-b"><img src="${ico}" alt="" loading="lazy"><span>${nom}</span><b>${fmt(cifra(k))}</b></span></li>`;
        const L = gruposDe(k), ab = FZ_AB.has(k) && L.length, off = S.uOff[k];
        return `<li class="fz-t${off ? ' off' : ''}${L.length && L.every(g => SEL.has(g.id)) ? ' sel' : ''}"><button class="fz-b" data-tipo="${k}" ${L.length ? '' : 'disabled'} title="Seleccionar y ver en el mapa"><img src="${ico}" alt="" loading="lazy"><span>${nom}${off ? '<i>Oculto en el mapa</i>' : ''}</span><b>${fmt(cifra(k))}</b></button>
          <button class="fz-v" data-ab="${k}" ${L.length ? '' : 'disabled'} aria-expanded="${!!ab}" aria-label="${nom}: dónde están" title="Dónde están">${FLECHA}</button><input type="checkbox" class="sw" data-k="${k}" ${off ? '' : 'checked'} aria-label="Mostrar ${nom} en el mapa" title="Mostrar en el mapa"></li>${ab ? `<li class="fz-s"><ul class="fz-g">${filasGr(L)}</ul></li>` : ''}`;
      }).join('')}</ul>` : '';
    }).join('') || '<p class="note">Tu país no tiene fuerzas armadas registradas.</p>'}
    ${listaGr}
    <p class="note">${toca} un tipo para seleccionar todas sus unidades y verlas en el mapa${TACTIL ? '' : ' (⇧ para añadirlas)'}; la flecha enseña dónde está cada grupo y el interruptor las muestra u oculta en el mapa. Solo tú conoces estas cifras. Material indicativo (IISS y Wikipedia, 2020-2025); espías: 1 por cada millón de habitantes.</p>`;
}
$('leg').innerHTML = EN_TIPOS.map((n, t) => `<button class="chip" data-t="${t}" aria-pressed="${S.enT[t]}"><span class="dot" style="background:${EN_COL[t]}"></span>${n}</button>`).join('');
$('leg').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; const t = +b.dataset.t; S.enT[t] = !S.enT[t]; b.setAttribute('aria-pressed', S.enT[t]); applyCam(); };
$('z').max = Math.log(ZMAX).toFixed(3);
$('z').oninput = e => { parar(); S.zoom = Math.exp(+e.target.value); applyCam(); };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
  if (e.key === ' ' && TJ && S.jugador && !e.repeat) { if (e.target.closest?.('button')) e.target.blur(); e.preventDefault(); pausar(); return; }   // sin el blur, el botón enfocado también se pulsaba y la pausa se deshacía
  if (/^[1-9]$/.test(e.key) && S.jugador) { grupoTecla(+e.key, e.ctrlKey || e.metaKey); e.preventDefault(); return; }
  if (e.key === 'Escape') { if (confirmaFin) confirmaFin(false); else if (!$('tuto').hidden) tutorial(false); else if (instId) cerrarInst(); else if (apuntando) { apuntar(false); pintaOrdenes(); } else if ([...GRANDES].some(p => !$(p).hidden)) { for (const p of GRANDES) $(p).hidden = true; pintaEnCamino(); } else if (!$('reaccion').hidden) $('reaccion').hidden = true; else if (SEL.size) { SEL.clear(); pintaOrdenes(); dirty = true; } else if ($('buscaBox').classList.contains('abierto')) buscador(false); else if (menuAbierto()) menu(null); else if (modo !== 'inicio' && !$('info').hidden) cerrarInfo(); return; }
  const st = 8 / S.zoom;
  if (e.key === '+') S.zoom *= 1.25; else if (e.key === '-') S.zoom /= 1.25;
  else if (e.key === 'ArrowLeft') S.lon -= st; else if (e.key === 'ArrowRight') S.lon += st;
  else if (e.key === 'ArrowUp') S.lat += st; else if (e.key === 'ArrowDown') S.lat -= st; else return;
  parar(); applyCam();
});
$('reg').innerHTML = '<option value="">Ir a región…</option>' + DATA.regiones.map((r, i) => `<option value="${i}">${esc(r.nombre)}</option>`).join('');
$('reg').onchange = e => {
  const r = DATA.regiones[e.target.value]; e.target.value = '';
  if (!r) return;
  if (r.nombre === 'Mundo') animateTo({ lon: S.lon, lat: 20, zoom: 1 }); else if (r.nombre === 'Antártida') animateTo({ lon: S.lon, lat: -80, zoom: 1.6 }); else focusBox(r.caja);
};
const names = [...NAC.paises].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
$('ql').innerHTML = names.map(p => `<option value="${esc(p.nombre)}">`).join('');
function buscar(txt) {
  const n = txt.trim().toLowerCase(); if (!n) return null;
  return names.find(p => p.nombre.toLowerCase() === n) || names.find(p => p.nombre.toLowerCase().startsWith(n));
}
$('q').onchange = e => {
  const p = buscar(e.target.value);
  if (p) { select(p.id, true); e.target.value = ''; e.target.blur(); }
};
addEventListener('resize', resize);

// ---------- Partida: nombre y país del jugador ----------
// Modos: 'inicio' (popup centrado con velo), 'mapa' (tarjeta compacta para elegir pulsando el globo), 'fin' (partida en marcha)
let modo = 'fin';
const PT = $('partida');
function modoPartida(m) {
  modo = m;
  PT.hidden = m === 'fin'; $('velo').hidden = m !== 'inicio';
  PT.className = 'box mov ' + m; colocar(PT);
  m === 'inicio' ? PT.setAttribute('aria-modal', 'true') : PT.removeAttribute('aria-modal');
  const hay = pintaGuardada();
  $('ptit').textContent = m === 'mapa' ? 'Elige tu país' : hay ? 'O empieza otra' : 'Nueva partida';
  document.body.classList.toggle('en-partida', m === 'fin' && !!S.jugador);
  $('yoBox').hidden = m !== 'fin' || !S.jugador;
  $('relojBox').hidden = m !== 'fin' || !TJ;
  $('opsBox').hidden = m !== 'fin' || !S.jugador;
  if (m !== 'fin') $('tienda').hidden = $('diplo').hidden = true;
  posPartida(); partidaSync();
  if (m === 'inicio') { if (hay) setTimeout(() => PT.querySelector('[data-continuar]')?.focus({ preventScroll: true }), 60); else if (!$('pNom').value.trim()) setTimeout(() => $('pNom').focus(), 60); }
}
function partidaSync() {
  if (modo === 'fin') return;
  const n = SOB.get(S.sel), nom = $('pNom').value.trim();
  if (n) {
    // Sin cifras militares: solo se conocen las del propio país, y aún no tienes ninguno
    $('pSel').innerHTML = `<div class="pp"><div><b>${esc(n.nombre)}</b><span class="cap">Capital: ${esc(n.capital || '—')}</span></div></div>
      <dl>
        ${num('Población', n.poblacion_con_territorios || n.poblacion)}
        ${row('PIB', n.pib_usd ? fmt(n.pib_usd / 1e9) + ' mil M$' : 'sin dato')}
        ${num('Territorio', n.area_tierra_km2_oficial || n.area_tierra_km2_geom, ' km²')}
        ${num('Zona económica', n.zee_km2_aprox, ' km²')}
      </dl>
      <p class="note">Las cifras militares de cada país son secretas: conocerás las tuyas al confirmar.</p>`;
  } else $('pSel').innerHTML = '';
  $('pAviso').textContent = !n ? (modo === 'mapa' ? 'Pulsa el nombre de un país en el globo para ver sus datos.' : 'Todavía no has elegido país.')
    : !nom ? 'Escribe tu nombre para poder confirmar.' : '';
  $('pMapa').textContent = n ? 'Ver en el mapa' : 'Elegir en el mapa';
  $('pOk').disabled = !(n && nom);
  $('pOk').textContent = n ? `Jugar con ${n.nombre}` : 'Confirmar';
}
function confirmar(conf) {
  const nom = $('pNom').value.trim().slice(0, 24); if (!nom || !SOB.has(S.sel)) return;
  const g = partidaGuardada();
  if (g?.S && conf !== true) {   // solo hay una partida guardada: empezar otra la sustituye
    confirma('Empezar otra partida', `Se borrará tu partida guardada con <b>${esc(SOB.get(g.S.jugador.pais).nombre)}</b> (${esc(FECHA.format(g.S.tiempo.t))}). No se puede deshacer.`, 'Empezar').then(si => { if (si) confirmar(true); });
    return;
  }
  S.jugador = { nombre: nom, pais: S.sel };
  try { localStorage.setItem('gw.nombre', nom); } catch {}
  iniciarTiempo(null); S.vistos = []; S.enemigos = {}; S.danos = {}; S.ejercito = null; S.guerra = {}; S.conquistas = {}; S.milMax = {}; S.derrota = false; S.fondos = null; S.pedidos = []; S.sats = []; S.vistosPais = []; S.bases = []; S.centrales = []; S.energia = {}; S.ventaE = {}; S.ultimatos = []; S.vuelos = []; S.impactos = []; S.represalias = []; S.victoria = null; S.grupos = {}; DEST = {}; TI_BASE = null; $('reaccion').hidden = true; S.diplo = {}; S.diploSel = null;
  reponCentrales(); aplicaConquistas(); iniciarNiebla(); S.diploIni = false; iniciarDiplomacia();
  pintaYo(); modoPartida('fin'); select(S.sel, true); dirty = true; LOG.length = 0; logNuevos = 0; pintaRegBtn(); tomaPartida();
  try { if (!localStorage.getItem('gw.tuto')) setTimeout(() => tutorial(true, 0), 1500); } catch {}
}
function pintaYo() {
  const j = S.jugador, n = j && SOB.get(j.pais); if (!n) return;
  $('yo').innerHTML = `<span class="mute">Comandante</span>${esc(j.nombre)} · <b>${esc(n.nombre)}</b>`;
  $('paisFl').textContent = bandera(j.pais);
}
// En pantallas estrechas la tarjeta va bajo la barra superior, cuya altura varía
function posPartida() { document.documentElement.style.setProperty('--barH', document.querySelector('.bar').getBoundingClientRect().bottom + 10 + 'px'); }
addEventListener('resize', posPartida);
try { $('pNom').value = localStorage.getItem('gw.nombre') || ''; } catch {}
$('pNom').oninput = partidaSync;
$('pNom').onkeydown = e => { if (e.key === 'Enter') $('pOk').disabled ? $('pBus').focus() : confirmar(); };
$('pBus').onchange = e => {
  const p = buscar(e.target.value);
  if (p) { select(p.id, true); e.target.value = ''; e.target.blur(); }
};
$('pMapa').onclick = () => {
  modoPartida('mapa');
  const f = S.sel && mainFeat(S.sel); if (f?.caja) focusBox(f.caja);
};
$('pOk').onclick = confirmar;
$('velo').onclick = () => modoPartida('mapa');
$('yo').onclick = () => S.jugador && select(S.jugador.pais, true);

// ---------- Tiempo de juego: 1 hora de juego = 24 s reales ----------
// La fecha de juego se guarda en milisegundos UTC (sin husos ni cambios de hora). La escala se fija por los
// desplazamientos: un caza (600 km/h) recorre 500 km en 20 s reales. Así 1 día de juego dura 9,6 min y 1 año ≈ 58,4 h.
const SEG_POR_HORA = 24;                                  // segundos reales que dura una hora de juego
const ANO_MS = 365.2425 * 864e5, K_T = 3600 / SEG_POR_HORA;   // ms de juego por ms real (150)
const FECHA = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_M = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });   // móvil: dd/mm/aa
const FECHA_C = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });   // móvil estrecho: dd/mm (si no cabe con el año)
let fechaSinAnio = false;
let TJ = null, tAncla = 0;            // TJ = { t: fecha de juego en el ancla, inicio, pausa }
function ahora() { return !TJ ? 0 : TJ.pausa ? TJ.t : TJ.t + (performance.now() - tAncla) * (TJ.k || K_T); }
// Cambia el ritmo del reloj (ms de juego por ms real) sin saltos; K_T es el normal
const VELS = [1, 2, 5, 10];   // velocidades del botón ×1
const KN = () => K_T * (S.vel || 1);   // ritmo normal con la velocidad elegida (VELS)
function ritmo(k) { if (!TJ || Math.abs((TJ.k || K_T) - k) < K_T * 1e-4) return; TJ.t = ahora(); tAncla = performance.now(); TJ.k = k; pintaReloj(true); }
function iniciarTiempo(d) {
  if (d) TJ = { ...d };
  else { const h = new Date(), t0 = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate(), 8); TJ = { t: t0, inicio: t0, pausa: false }; }
  TJ.k = KN(); tPrev = 0;
  tAncla = performance.now(); pintaReloj(true);
}
// El reloj solo lo para el jugador: ningún suceso del juego lo pausa, por grave que sea (Miguel). Excepción: la derrota, que acaba la partida
function pausar(p = !TJ.pausa) {
  TJ.t = ahora(); tAncla = performance.now(); TJ.pausa = p;
  dirty = true; pintaReloj(true); snap(); pantallaEncendida();
}
const diaDe = t => Math.floor(t / 864e5);
let relojTxt = '';
function pintaReloj(forzar) {
  if (!TJ) return;
  const t = ahora(), d = new Date(t), txt = `${(MOVIL.matches ? (fechaSinAnio ? FECHA_C : FECHA_M) : FECHA).format(d)} · ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  if (txt !== relojTxt || forzar) {
    relojTxt = txt; const f = $('fechaTxt'); f.textContent = txt;
    if (MOVIL.matches && !fechaSinAnio && f.scrollWidth > f.clientWidth + 1) { fechaSinAnio = true; return pintaReloj(true); }   // sin el año si no cabe entera
  }
  $('pausa').innerHTML = TJ.pausa
    ? '<svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M1.5 1.2v11.6L11 7z" fill="currentColor"/></svg>'
    : '<svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><rect x="1.5" y="1.2" width="3.2" height="11.6" rx="1" fill="currentColor"/><rect x="7.3" y="1.2" width="3.2" height="11.6" rx="1" fill="currentColor"/></svg>';
  $('pausa').setAttribute('aria-label', TJ.pausa ? 'Reanudar el tiempo' : 'Pausar el tiempo');
  $('pausa').title = TJ.pausa ? 'Reanudar' : 'Pausar';
  $('relojBox').classList.toggle('pausado', TJ.pausa);
}
setInterval(pintaReloj, 100);
$('pausa').onclick = () => pausar();
function pintaVel() { $('velBtn').textContent = '×' + (S.vel || 1); $('velBtn').title = `Velocidad del tiempo: ×${S.vel || 1} (pulsa para cambiarla)`; }
$('velBtn').onclick = () => { S.vel = VELS[(VELS.indexOf(S.vel || 1) + 1) % VELS.length]; ritmo(KN()); pintaVel(); snap(); };

// ---------- Economía: presupuesto de defensa y tienda ----------
// El presupuesto de defensa de cada país (SIPRI) crece un 1 % por cada año de juego desde el inicio de la partida y se
// ingresa poco a poco en tus fondos (S.fondos, en dólares) al ritmo del reloj; empiezas con un mes. Con los fondos se
// compra en la tienda: cada pedido llega tras unas horas de juego a tu base principal de su tipo. Precios y plazos en
// combate.json («tienda»); crecimiento y fondos iniciales en «economia».
const ECO = COMB.economia, TIENDA = COMB.tienda;
const anioDe = t => new Date(t).getUTCFullYear();
// Dueño actual de un país (el conquistador de su conquistador, si lo hay)
function duenoDe(p) { const C = S.conquistas || {}; let i = 0; while (C[p] && i++ < 50) p = C[p]; return p; }
// Potencia eléctrica en pie de un país, en MW: cuenta lo que queda de cada central dañada. Se recalcula cada segundo
let mwCache = new Map();
function mwEnPie(pais) {
  const c = mwCache.get(pais), ya = performance.now(); if (c && ya - c.t < 1000) return c.mw;
  let mw = 0; PLANTS.forEach((p, i) => { if (p.sob === pais) { const r = S.danos?.['e' + i]; mw += r ? p.mw * Math.max(0, r.hp) / r.max : p.mw; } });
  mwCache.set(pais, { t: ya, mw }); return mw;
}
function mwTodos() {   // lo mismo para todos de una pasada (la lista de compradores)
  const T = new Map(), ya = performance.now(); for (const p of SOB.keys()) T.set(p, 0);
  PLANTS.forEach((p, i) => { if (!T.has(p.sob)) return; const r = S.danos?.['e' + i]; T.set(p.sob, T.get(p.sob) + (r ? p.mw * Math.max(0, r.hp) / r.max : p.mw)); });
  for (const [p, mw] of T) mwCache.set(p, { t: ya, mw });
}
// Capacidad de la que dispone un país: sus centrales en pie, más la que le transfieren por acuerdo y menos la que cede.
// S.energia[país] = MW que te transfiere ese país (> 0) o que le transfieres tú (< 0); se pacta en Diplomacia
function mwNeto(pais) {
  const yo = S.jugador?.pais, E = S.energia || {}, mw = mwEnPie(pais); if (!yo) return mw;
  if (pais !== yo) return Math.max(0, mw - (E[pais] || 0));
  return Math.max(0, Object.entries(E).reduce((s, [p, v]) => s + (v > 0 ? Math.min(v, mwEnPie(p)) : v), mw));   // nadie transfiere más de lo que le queda en pie
}
const fmtMW = mw => mw >= 1000 ? `${fmt(mw / 1000, mw < 1e5 && mw % 1000 ? 1 : 0)} GW` : `${fmt(mw)} MW`;
const aporteCentrales = pais => mwNeto(pais) * ECO.usd_por_mw;
// Energía vendida: S.ventaE[país] = dólares al año por MW de un acuerdo de S.energia en el que cedes (< 0). Si tus centrales ya no
// dan para todo lo pactado, se entrega (y se cobra) en proporción
const vendida = pais => S.ventaE?.[pais] && S.energia?.[pais] < 0 ? -S.energia[pais] : 0;
function cortaEnergia(pais) { delete S.energia?.[pais]; delete S.ventaE?.[pais]; }
function ingresoVentas() {
  const L = Object.keys(S.ventaE || {}).filter(vendida); if (!L.length) return 0;
  const E = S.energia, hay = mwEnPie(S.jugador.pais) + Object.entries(E).reduce((s, [p, v]) => s + (v > 0 ? Math.min(v, mwEnPie(p)) : 0), 0);
  return L.reduce((s, p) => s + vendida(p) * S.ventaE[p], 0) * Math.min(1, hay / Math.max(1, cedida()));
}
const aporteConquistas = (pais, t = ahora()) => Object.keys(S.conquistas || {}).reduce((s, p) => s + (duenoDe(p) === pais ? presupuestoPropio(p, t) : 0), 0);
// Presupuesto anual de defensa, en dólares, en la fecha t: el propio, el de los países conquistados y lo que aportan las centrales
const presupuesto = (pais, t = ahora()) => presupuestoPropio(pais, t) + aporteConquistas(pais, t) + (TJ ? aporteCentrales(pais) + (pais === S.jugador?.pais ? ingresoVentas() : 0) : 0);
function presupuestoPropio(pais, t = ahora()) {
  const g = SOB.get(pais)?.gasto_militar_usd || 0;
  if (!g || !TJ) return g;
  return g * (1 + ECO.crecimiento_anual) ** Math.max(0, anioDe(t) - anioDe(TJ.inicio));
}
function musd(d) { return d >= 1e9 ? `${fmt(d / 1e9, d < 1e11 ? 2 : 1)} mil M$` : d >= 1e6 ? `${fmt(d / 1e6, d < 1e7 ? 1 : 0)} M$` : `${fmt(d / 1e3)} mil $`; }
function ingresos(dt) {
  const yo = S.jugador?.pais; if (!yo) return;
  if (S.fondos == null) S.fondos = presupuesto(yo) * ECO.fondos_iniciales_meses / 12;
  S.fondos += presupuesto(yo) * dt / ANO_MS;
  const t = ahora();
  if (S.pedidos?.some(p => p.llega <= t)) {
    for (const p of S.pedidos.filter(p => p.llega <= t)) entregar(p);
    S.pedidos = S.pedidos.filter(p => p.llega > t);
    if (!$('tienda').hidden) pintaTienda();
    snap();
  }
}
const nomUds = (k, n) => (n === 1 ? SING[k] : ICO[k].nom).replace(/^\p{Lu}(?!\p{Lu})/u, c => c.toLowerCase());   // «1 Mt» no pasa a minúsculas
function entregar(p) {
  const E = ejercito(), c = CU[p.k]; if (!E) return;
  let b = p.pos ? { pos: p.pos, nombre: p.base } : destinos(p.k)[0];
  if (!b || destruida(b.pos)) b = masCercanas({ k: p.k, pos: b?.pos || E.g[0]?.base || [0, 1, 0] })[0]?.[1];   // destruida mientras llegaba: a la más cercana
  if (!b) return;
  const pos = [...b.pos];
  const g = E.g.find(g => g.k === p.k && g.n > 0 && g.estado === 'base' && !g.origen && angKm(V3(g.base), V3(pos)) < 1);
  if (g) { g.n += p.n; g.nMax += p.n; g.hp += p.n * c.vida; if (c.municion) g.mun = (g.mun || 0) + p.n * c.municion; }
  else E.g.push({ id: ++E.sig, k: p.k, n: p.n, nMax: p.n, hp: p.n * c.vida, base: pos, pos: [...pos], lugar: b.nombre, estado: 'base', obj: null, objNom: '', radio: 100, mun: c.municion ? p.n * c.municion : undefined });
  E.max += p.n * c.vida;
  aviso(`Entregado: ${fmt(p.n)} ${nomUds(p.k, p.n)} en ${b.nombre}`, 'bueno', pos); sfx('entrega', { txt: `Entregado: ${fmt(p.n)} ${nomUds(p.k, p.n)} en ${b.nombre}`, donde: { pos } });
  descubre(V3(pos), VISION(p.k)); dirty = true;
}
// Cuántas unidades de un tipo hacen falta para destruir un tanque con toda su munición (los drones, cada 5)
const porTanque = c => Math.ceil(CU.tanques.vida / (c.ataque * c.contra.blindado * c.municion));
// Unidades que salen de la casilla de cantidad: en lo que se vende por packs (T.pack) se escriben packs; en el resto,
// unidades, redondeadas al lote
const udsDe = (T, v) => T.pack ? Math.max(1, Math.round(+v || 0)) * T.lote : Math.max(T.lote, Math.round((+v || 0) / T.lote) * T.lote);
function comprar(k, n) {   // n: unidades, siempre en lotes enteros (udsDe)
  const T = TIENDA[k]; if (!T || !S.jugador) return;
  const coste = n * T.precio_musd * 1e6;
  if (coste > (S.fondos || 0)) { aviso(`Fondos insuficientes: necesitas ${musd(coste)}`, 'malo'); return; }
  const D = destinos(k); if (!D.length) { aviso('No tienes ninguna base donde recibirlo', 'malo'); return; }
  S.fondos -= coste;
  // Varios lugares: los lotes se reparten a partes iguales (los que sobran, a los primeros)
  const lotes = n / T.lote, van = D.map((b, i) => [b, (Math.floor(lotes / D.length) + (i < lotes % D.length ? 1 : 0)) * T.lote]).filter(([, c]) => c > 0);
  for (const [b, c] of van) (S.pedidos ??= []).push({ k, n: c, coste: coste * c / n, t0: ahora(), llega: ahora() + T.entrega_h * 36e5, base: b.nombre, pos: [...b.pos] });
  pintaEnCamino();
  aviso(`Pedido: ${fmt(n)} ${nomUds(k, n)} · ${n === 1 ? 'llega' : 'llegan'} a ${van.map(([b, c]) => van.length > 1 ? `${b.nombre} (${fmt(c)})` : b.nombre).join(', ')} en ${dur(T.entrega_h)}`);
  pintaTienda(); snap();
}
// Lugares de entrega: DEST[k] = ids de bases elegidas para ese tipo; si no, la base desde la que abriste la tienda; si no, la principal
let DEST = {}, TI_BASE = null, TI_AB = null;
function destinos(k) {
  const L = misBases(DOM_DE[k]), el = (DEST[k] || []).map(id => L.find(b => b.id === id)).filter(Boolean); if (el.length) return el;
  const b = L.find(b => b.id === TI_BASE) || L[0]; return b ? [b] : [];
}
function abreTienda(base = null, energia = false) { TI_BASE = base; if (base) DEST = {}; $('tienda').hidden = false; pintaTienda(); pintaEnCamino(); if (energia) verCentrales(); }
const verCentrales = () => $('tCen')?.scrollIntoView({ block: 'start' });
// Centrales eléctricas: no llegan a una base, se construyen en el punto del mapa que elijas
function centralesHTML() {
  const f = S.fondos || 0, ce = COMB.instalaciones.central_electrica;
  return `<h3 id="tCen">Centrales eléctricas</h3>
    <p class="note">Eliges en el mapa dónde construirlas, en tu país o en uno conquistado. Suben tu presupuesto, tu soberanía y la capacidad que puedes transferir en Diplomacia.</p>
    <ul class="ti-l ti-cen">${CEN.tipos.map((T, i) => `<li data-cen="${i}"><img src="${enIco(T.tipo)}" alt=""><div class="ti-n"><b>${EN_NOM[T.tipo]}</b><span>${fmtMW(T.mw)} · obra ${dur(T.construccion_h)}</span>
      <span>+${musd(T.mw * ECO.usd_por_mw)} al año · vida ${fmt((ce.vida_base + ce.vida_por_mw * T.mw) * (T.tipo === NUC ? ce.nuclear_x : 1))}</span></div>
      <button class="pri" data-construir="${i}" ${T.precio_musd * 1e6 > f ? 'disabled' : ''} aria-label="Construir ${minus(EN_NOM[T.tipo])}: ${musd(T.precio_musd * 1e6)}">${musd(T.precio_musd * 1e6)}</button></li>`).join('')}</ul>`;
}
const txtDest = D => D.length > 2 ? `${D.length} lugares` : D.map(b => b.nombre).join(' y ');
const TIENDA_GRUPOS = [['Defensa antiaérea', ['baterias_antiaereas']], ['Misiles', ['srbm', 'srbm_racimo', 'antisubmarinos', 'mrbm', 'irbm', 'nuclear_tactico', 'nuclear_medio', 'cabezas_nucleares', 'termonuclear']], ['Personal', ['efectivos_activos', 'reservistas', 'paramilitares', 'espias']], ['Tierra', ['tanques']], ['Aire', ['aviones_combate', 'helicopteros_ataque', 'drones']],
  ['Mar', ['corbetas', 'fragatas', 'destructores', 'cruceros', 'buques_anfibios', 'submarinos_convencionales', 'submarinos_nucleares', 'portaaviones']]];
function pintaTienda() {
  const el = $('tienda'), yo = S.jugador?.pais; if (el.hidden || !yo) return;
  const P = presupuesto(yo), f = S.fondos || 0, deBase = S.bases?.find(b => b.id === TI_BASE), cants = {};
  for (const li of el.querySelectorAll('.ti-l li[data-k]')) cants[li.dataset.k] = li.querySelector('[data-cant]')?.value;   // no perder lo que estés escribiendo
  const fila = k => {
    const T = TIENDA[k], c = CU[k], D = destinos(k), b = D[0], lote = T.lote, coste = lote * T.precio_musd * 1e6;
    return `<li data-k="${k}"><img src="${ICO[k].ico}" alt=""><div class="ti-n"><b>${esc(ICO[k].nom)}</b>
      <span>${T.pack ? `${musd(coste)} el pack de ${lote}` : lote > 1 ? `${musd(coste)} por cada ${lote}` : `${musd(coste)} por unidad`} · entrega ${dur(T.entrega_h)}</span>
      <span>${SOLO_SUB(k) ? `solo contra submarinos a la vista · alcance ${fmt(c.alcance_km)} km · daño ${fmt(c.misil.dano)}` : c.misil ? `alcance ${fmt(c.alcance_km)} km · ${c.misil.nuclear ? `nuclear, ${fmt(c.misil.kt)} kt` : 'convencional'} · daño ${fmt(c.misil.dano)} en ${fmt(c.misil.radio_km, 1)} km` : c.antimisil ? `derriba misiles, cazas y helicópteros a ${fmt(c.alcance_km)} km · ${c.municion} interceptores · vida ${fmt(c.vida)}` : T.pack ? `cada ${porTanque(c)} destruyen un tanque · alcance ${fmt(c.alcance_km)} km` : `vida ${fmt(c.vida)} · ataque ${fmt(c.ataque)}${c.alcance_km ? ` · alcance ${fmt(c.alcance_km)} km` : ''}`}${c.accion_km ? ` · acude a defender a ${fmt(c.accion_km)} km` : ''}</span></div>
      <input type="number" min="${T.pack ? 1 : lote}" step="${T.pack ? 1 : lote}" value="${cants[k] || (T.pack ? 1 : lote)}" data-cant ${T.pack ? `title="Número de packs de ${lote}" aria-label="Packs de ${lote} ${esc(nomUds(k, lote))}"` : `aria-label="Cantidad de ${esc(ICO[k].nom)}"`}>
      <button class="pri" data-comprar="${k}" ${!b || coste > f ? 'disabled' : ''} title="${!b ? 'No tienes base de este tipo' : ''}">${musd(coste)}</button>
      ${b ? `<button class="ti-d" data-dest="${k}" aria-expanded="${TI_AB === k}">Entrega en <b>${esc(txtDest(D))}</b> ${TI_AB === k ? '▴' : '▾'}</button>` : ''}
      ${TI_AB === k ? `<div class="ti-ch">${[...new Set([...D, ...misBases(DOM_DE[k]).filter(b => b.id[0] === 'b'), ...misBases(DOM_DE[k])])].slice(0, 60).map(b => `<label><input type="checkbox" data-lugar="${b.id}" ${D.includes(b) ? 'checked' : ''}>${esc(b.nombre)}</label>`).join('')}</div>` : ''}</li>`;
  };
  const ySc = el.scrollTop, yCh = el.querySelector('.ti-ch')?.scrollTop;
  el.innerHTML = `${CERRAR}<h2>Tienda</h2>
    ${deBase ? `<p class="note">Creando en <b>${esc(deBase.nombre)}</b>${deBase.mar ? '' : ' (sin puerto: los barcos van a tu puerto principal)'}. <button class="ti-x" data-nobase>Volver a la entrega normal</button></p>` : ''}
    <div class="ti-fondos"><div><span>Fondos disponibles</span><b id="tFondos">${musd(f)}</b></div>
      <div><span>Presupuesto de defensa ${anioDe(ahora())}</span><b>${musd(P)}</b><i>+${fmt(ECO.crecimiento_anual * 100)} % cada año · ingresas ${musd(P / 365.2425)} al día de juego</i></div>
      <div class="ti-en"><span>Centrales eléctricas · ${fmtMW(Math.round(mwNeto(yo)))}</span><b>${musd(aporteCentrales(yo))} al año</b><button class="sec" data-vercen>Construir</button></div>
      <div class="ti-en"><span>Energía vendida · ${fmtMW(Object.keys(S.ventaE || {}).reduce((s, p) => s + vendida(p), 0))}</span><b>${Object.keys(S.ventaE || {}).some(vendida) ? musd(ingresoVentas()) + ' al año' : 'Sin contratos'}</b><button class="sec" data-vende>Vender</button></div></div>
    ${TIENDA_GRUPOS.map(([tit, ks]) => `<h3>${tit}</h3><ul class="ti-l">${ks.filter(k => TIENDA[k]).map(fila).join('')}</ul>`).join('')}
    ${centralesHTML()}
    <div id="tPedidos">${pedidosHTML()}</div>`;
  el.scrollTop = ySc; if (yCh && el.querySelector('.ti-ch')) el.querySelector('.ti-ch').scrollTop = yCh;
  refrescaTienda();
}
function pedidosHTML() {
  const obras = enObras(), L = [...(S.pedidos || []), ...obras]; if (!L.length) return '';
  const t = ahora();
  return `<h3>${obras.length ? (S.pedidos?.length ? 'En camino y en obras' : 'En obras') : 'En camino'}</h3><ul class="ti-ped">${L.map(p => filaPedido(p, t)).join('')}</ul>`;
}
// Progreso de un pedido (0-100), desde que se compró hasta que llega; los anteriores a esto no guardaban la compra
const progPedido = (p, t = ahora()) => { const t0 = p.t0 ?? p.llega - (TIENDA[p.k]?.entrega_h || 1) * 36e5; return Math.max(0, Math.min(100, (t - t0) / Math.max(1, p.llega - t0) * 100)); };
const enObras = () => (S.jugador && S.centrales || []).filter(c => !c.ok).map(c => ({ ico: enIco(c.t), txt: `${EN_NOM[c.t]} en ${c.nombre}`, t0: c.ini, llega: c.lista }));   // con la forma de un pedido
const filaPedido = (p, t) => `<li><img src="${p.ico || ICO[p.k].ico}" alt=""><div><span>${p.txt ? esc(p.txt) : `${fmt(p.n)} ${esc(nomUds(p.k, p.n))} → ${esc(p.base)}`}</span><i class="pg"><s style="width:${progPedido(p, t)}%"></s></i></div><b>${durJ(Math.max(0, (p.llega - t) / 36e5))}</b></li>`;
// Con la tienda cerrada, los pedidos en camino se ven en una tarjeta bajo la barra (pulsarla abre la tienda)
let enCaminoX = -Infinity;   // fecha de juego en que se ocultó con la ✕
function pintaEnCamino() {
  const el = $('enCamino'), obras = enObras(), L = [...(S.jugador && S.pedidos || []), ...obras];
  if (!L.length || !$('tienda').hidden || !L.some(p => p.t0 > enCaminoX)) { el.hidden = true; return; }   // con la ✕, oculto hasta el próximo pedido
  const t = ahora(), ord = [...L].sort((a, b) => a.llega - b.llega);
  el.innerHTML = `<button class="sx" aria-label="Ocultar los pedidos en camino" title="Ocultar hasta el próximo pedido">${XS}</button><b>${obras.length === L.length ? 'En obras' : 'En camino'} <em>${L.length}</em></b><ul class="ti-ped">${ord.slice(0, 4).map(p => filaPedido(p, t)).join('')}</ul>${L.length > 4 ? `<span class="mas">y ${L.length - 4} más · abre la tienda</span>` : ''}`;
  el.hidden = false;
}
$('enCamino').addEventListener('click', e => { if (e.target.closest('.sx')) { enCaminoX = ahora(); $('enCamino').hidden = true; return; } abreTienda(); });
$('enCamino').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abreTienda(); } });
// Cada segundo: fondos, pedidos y botones (sin redibujar las cantidades que estés escribiendo)
function refrescaTienda() {
  const el = $('tienda'); if (el.hidden) return;
  const f = S.fondos || 0; $('tFondos').textContent = musd(f); $('tPedidos').innerHTML = pedidosHTML();
  for (const b of el.querySelectorAll('[data-construir]')) b.disabled = CEN.tipos[b.dataset.construir].precio_musd * 1e6 > f;
  for (const li of el.querySelectorAll('.ti-l li[data-k]')) {
    const k = li.dataset.k, T = TIENDA[k], n = udsDe(T, li.querySelector('[data-cant]').value), coste = n * T.precio_musd * 1e6, b = li.querySelector('[data-comprar]');
    b.textContent = musd(coste); if (!b.title) b.disabled = coste > f;
  }
}
$('tienda').addEventListener('input', e => { if (e.target.dataset.cant !== undefined) refrescaTienda(); });
$('tienda').addEventListener('click', e => {
  if (e.target.closest('.cerrar')) { $('tienda').hidden = true; pintaEnCamino(); return; }
  const d = e.target.closest('[data-dest]'); if (d) { TI_AB = TI_AB === d.dataset.dest ? null : d.dataset.dest; pintaTienda(); return; }
  if (e.target.closest('[data-nobase]')) { TI_BASE = null; pintaTienda(); return; }
  if (e.target.closest('[data-vercen]')) return verCentrales();
  if (e.target.closest('[data-vende]')) { S.diploSel = null; EN_ABRE = null; COMPRAN = true; return abreDiplo(); }
  const ob = e.target.closest('[data-construir]'); if (ob) return empiezaCentral(+ob.dataset.construir);
  const b = e.target.closest('[data-comprar]'); if (!b) return;
  comprar(b.dataset.comprar, udsDe(TIENDA[b.dataset.comprar], b.closest('li').querySelector('[data-cant]').value));
});
$('tienda').addEventListener('change', e => {
  const id = e.target.dataset?.lugar; if (!id) return;
  const k = e.target.closest('li').dataset.k, L = new Set(destinos(k).map(b => b.id));
  e.target.checked ? L.add(id) : L.delete(id);
  DEST[k] = [...L]; pintaTienda();   // sin ninguno marcado, vuelve a la base principal
});
$('tiendaBtn').onclick = () => { if ($('tienda').hidden) abreTienda(); else { $('tienda').hidden = true; pintaEnCamino(); } };

// ---------- Diplomacia: conversaciones con otros países ----------
// Puedes escribir a cualquier país, en son de amistad o de conflicto. En el alojamiento propio responde Claude en el papel
// de su gobierno (servidor/, con la clave de la API del juego); sin servidor (el artefacto de claude.ai, o en local sin
// credenciales) o si se agotan los topes, contesta el motor sin conexión (web/diplomacia.js). Cada respuesta cambia la
// relación (−100 a 100) y puede traer una decisión: aceptar la paz, un alto el fuego o una alianza, romper la alianza,
// declarar la guerra o rendirse. La relación de partida sale de las organizaciones que compartís (alianzas.json).
const ORGS = ALIANZAS.organizaciones;
const PESO_ORG = { automatica: 40, asistencia: 25, consulta: 10, ninguna: 4 };
const orgsComunes = (a, b) => ORGS.filter(o => o.miembros?.includes(a) && o.miembros.includes(b));
// Motor sin conexión (web/diplomacia.js + diplomacia.json): perfiles, conflictos y relaciones bilaterales a diciembre de 2026
const infoPais = id => { const n = SOB.get(id); return n && { nombre: n.nombre, capital: n.capital, subregion: n.subregion, fronteras: n.fronteras || [], nucleares: n.cabezas_nucleares || 0 }; };
infoPais.todos = () => [...SOB.keys()];
const MOTOR = crearMotor(DIPLO_KB, infoPais);
// ¿Hay servidor con Claude? (en bonitu.es y con npm run dev con credenciales, sí; en el artefacto de claude.ai, no).
// La API está en el mismo sitio o en la dirección de <meta name="gw-api"> (bonitu.es → Worker de Cloudflare), que pone
// scripts/publicar-bonitu.sh al copiar el juego
const API = (() => { const u = document.querySelector('meta[name="gw-api"]')?.content?.trim(); return u ? u.replace(/\/*$/, '/') : ''; })();
let IA = null, diploOcupado = false;
fetch(API + 'api/estado', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { IA = j?.claude ? j : null; if (IA && !$('diplo').hidden) pintaDiplo(); }).catch(() => {});
function diplo(pais) {
  S.diplo ??= {};
  if (!S.diplo[pais]) {
    let rel = 0;
    for (const o of orgsComunes(S.jugador?.pais, pais)) rel += o.tipo === 'organizacion_global' ? 0 : PESO_ORG[o.defensa_mutua] ?? 4;
    rel = Math.min(80, rel) + (S.jugador ? MOTOR.relacionInicial(pais, S.jugador.pais) : 0);
    S.diplo[pais] = { rel: Math.max(-100, Math.min(90, Math.round(rel))), estado: 'paz', msgs: [], usados: [] };
  }
  return S.diplo[pais];
}
// Al empezar (o al cargar una partida anterior a esto): las guerras y treguas reales de tu país siguen vigentes
function iniciarDiplomacia() {
  if (!S.jugador || S.diploIni) return;
  S.diploIni = true;
  const guerras = [];
  for (const s of MOTOR.situacionInicial(S.jugador.pais)) {
    if (!SOB.has(s.pais) || S.conquistas?.[s.pais]) continue;
    const d = diplo(s.pais);
    if (s.estado === 'guerra') { d.estado = 'guerra'; guerra(s.pais, { inicial: true }); guerras.push(`${SOB.get(s.pais).nombre} (${s.conflicto})`); }
    else if (s.estado === 'alto' && d.estado === 'paz') d.estado = 'alto';
  }
  if (guerras.length) aviso(`Tu país ya está en guerra con ${guerras.join(', ')}`, 'malo');
}
const estadoDiplo = pais => S.conquistas?.[pais] ? 'conquistado' : rendido(pais) ? 'rendido' : S.guerra?.[pais] ? 'guerra' : diplo(pais).estado;
const ESTADOS = { paz: 'En paz', guerra: 'En guerra', alto: 'Alto el fuego', alianza: 'Aliados', rendido: 'Rendido', conquistado: 'Conquistado' };
function terminaGuerra(pais) {
  for (const e of guarnicion(pais)) if (enMarchaE(e)) { e.base ??= [...e.pos]; e.estado = 'regreso'; e.ruta = rutaPara(e, e.base).ruta?.map(p => [...p]) || [[...e.base]]; e.sale = ahora(); }
  delete S.guerra[pais];
  for (const g of S.ejercito?.g || []) {
    if (!(g.estado === 'atacando' || g.estado === 'ruta')) continue;
    const sob = g.blanco?.pais || g.contra || g._sob || (g.obj && byId.get(idAt(...toUV(V3(g.obj))).o)?.jug);
    if (sob === pais) sueltaBlanco(g);
  }
  if (BAT.pais === pais) BAT.pais = null;
  dirty = true;
}
function aplicaDecision(pais, dec, ia = false) {
  const d = diplo(pais), n = SOB.get(pais).nombre, enGuerra = !!S.guerra?.[pais] && !rendido(pais);
  // Con Claude, Claude propone y el juego decide: no se puede convencer a un país de rendirse con buenas palabras
  if (ia) {
    const P = MOTOR.perfil(pais);
    if (dec === 'aceptar_alianza' && (d.rel < 25 || P.riv.includes(S.jugador.pais) || d.traicion)) dec = 'ninguna';
    else if (dec === 'declarar_guerra' && d.rel > -50) dec = 'ninguna';
    else if (dec === 'rendirse' && soberania(pais) > .3) dec = 'ninguna';
    else if (dec === 'romper_alianza' && d.rel >= 20) dec = 'ninguna';
  }
  if ((dec === 'aceptar_paz' || dec === 'aceptar_alto_el_fuego') && enGuerra) {
    terminaGuerra(pais); d.estado = dec === 'aceptar_paz' ? 'paz' : 'alto';
    hecho(pais, dec === 'aceptar_paz' ? 'paz' : 'alto');
    aviso(`${n} acepta ${dec === 'aceptar_paz' ? 'la paz' : 'un alto el fuego'}: tus tropas detienen el ataque`, 'bueno');
  } else if (dec === 'aceptar_alianza' && !enGuerra && d.estado !== 'alianza') { d.estado = 'alianza'; hecho(pais, 'alianza'); aviso(`${n} acepta una alianza contigo`, 'bueno'); }
  else if (dec === 'romper_alianza' && d.estado === 'alianza') { d.estado = 'paz'; hecho(pais, 'ruptura_ellos'); aviso(`${n} rompe su alianza contigo`, 'malo'); }
  else if ((dec === 'aceptar_paz') && d.estado === 'alto' && !enGuerra) { d.estado = 'paz'; hecho(pais, 'paz'); aviso(`${n} firma la paz contigo`, 'bueno'); }
  else if (dec === 'declarar_guerra' && !S.guerra?.[pais]) { d.estado = 'guerra'; guerra(pais, { porEllos: true }); aviso(`${n} te declara la guerra`, 'malo'); }
  else if (dec === 'rendirse' && enGuerra && soberania(pais) <= .5) { hecho(pais, 'rendicion'); rendicion(pais); }
}
// Memoria de la partida por país (lo que Claude recuerda de vuestra historia): los últimos 15 hechos, con su fecha de juego,
// un código (k) y, si hace falta, el tercer país (x). El texto lo escribe el servidor (servidor/expediente.mjs, HECHOS)
function hecho(pais, k, x) {
  if (!S.jugador || !SOB.has(pais) || pais === S.jugador.pais) return;
  const L = diplo(pais).hechos ??= []; L.push({ t: ahora(), k, ...(x ? { x } : {}) }); if (L.length > 15) L.shift();
}
// --- Con Claude: Claude hace de gobierno de cada país ---
// Lo responde el servidor del juego (servidor/nucleo.mjs) con su propia clave de la API: los jugadores no necesitan
// cuenta. El navegador manda solo datos: los países, el nombre del jugador, la conversación y el estado de la partida
// (números, ids y hechos codificados); el servidor escribe el expediente y las reglas. La respuesta llega en NDJSON:
// trozos de texto ({t}) que se ven mientras Claude escribe y al final {fin: {texto, relacion, decision}}, que el juego
// valida antes de aplicar (aplicaDecision con ia = true).
let diploCtl = null, diploVivo = '', diploPais = null;
function estadoPartida(pais) {
  const yo = S.jugador.pais, d = diplo(pais), G = S.guerra?.[pais], L = S.enemigos?.[pais], mx = S.milMax?.[pais];
  const mil = L ? L.reduce((s, e) => s + Math.max(0, e.hp), 0) : 0;
  return {
    fecha: ahora(), estado: estadoDiplo(pais), rel: d.rel, guerraDesde: G?.desde ?? null,
    sobAi: soberania(pais), sobYo: soberania(yo), poderAi: power(SOB.get(pais)), poderYo: power(SOB.get(yo)),
    perdida: L && mx ? Math.max(0, 1 - mil / mx) : 0,
    instDan: Object.keys(S.danos || {}).filter(id => instInfo(id)?.sob === pais).length,
    promesa: !!d.promesa, traicion: !!d.traicion,
    conquistas: Object.entries(S.conquistas || {}).filter(([, a]) => a === yo).map(([p]) => p),
    guerras: Object.keys(S.guerra || {}).filter(x => x !== pais && !rendido(x) && SOB.has(x)),
    hechos: (d.hechos || []).filter(h => h.k),
  };
}
// Lo que se enseña mientras escribe: todo menos la línea final de datos
const visibleIA = text => text.split('###')[0].replace(/#+\s*$/, '').trim();
async function respuestaIA(pais, d) {
  const cuerpo = {
    pais, yo: S.jugador.pais, jugador: S.jugador.nombre, partida: estadoPartida(pais),
    mensajes: d.msgs.filter(m => !m.error).slice(-21).map(m => ({ de: m.de, txt: m.txt })),
  };
  let txt = '';
  try {
    const r = await fetch(API + 'api/diplomacia', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: diploCtl.signal });
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw { code: e.error || 'fallo' }; }
    const lector = r.body.getReader(), dec = new TextDecoder(); let buf = '', fin = null;
    for (;;) {
      const { value, done } = await lector.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      for (let k; (k = buf.indexOf('\n')) >= 0;) {
        const l = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (!l) continue;
        const m = JSON.parse(l);
        if (m.t) {
          txt += m.t; diploVivo = visibleIA(txt); const el = $('dVivo');
          if (el && diploVivo) { el.classList.remove('esc'); el.textContent = diploVivo; const ms = $('dMsgs'); if (ms) ms.scrollTop = ms.scrollHeight; }
        } else if (m.fin) fin = m.fin;
        else if (m.error) throw { code: m.error };
      }
    }
    if (!fin) throw { code: 'fallo' };
    return { respuesta: fin.texto || visibleIA(txt), relacion: fin.relacion, decision: fin.decision };
  } catch (e) {
    throw { code: e?.name === 'AbortError' ? 'cancelado' : e?.code || 'fallo', text: txt };
  }
}
// Respuesta del motor sin conexión con todo lo que sabe el juego de ambos países
function respuestaMotor(pais, txt, d) {
  const yo = S.jugador.pais, G = S.guerra?.[pais];
  return MOTOR.responder({
    ai: pais, yo, d, txt, estado: estadoDiplo(pais), jugador: S.jugador.nombre,
    poderAi: power(SOB.get(pais)), poderYo: power(SOB.get(yo)), sbAi: soberania(pais), sbYo: soberania(yo),
    enGuerraCon: Object.keys(S.guerra || {}).filter(x => !rendido(x)), conquistas: Object.keys(S.conquistas || {}).filter(x => S.conquistas[x] === yo),
    orgsComunes: orgsComunes(yo, pais).filter(o => o.tipo !== 'organizacion_global'), diasGuerra: G ? (ahora() - G.desde) / 864e5 : 0,
  });
}
const conClaude = () => !!IA && S.diploIA !== false;
async function enviaDiplo(pais, txt) {
  txt = String(txt || '').trim().slice(0, 600); if (!txt || diploOcupado || !S.jugador) return;
  const d = diplo(pais), ia = conClaude(); d.msgs.push({ de: 'yo', txt, t: ahora() });
  diploOcupado = true; diploPais = pais; diploVivo = ''; diploCtl = ia ? new AbortController() : null; pintaDiplo();
  let r;
  try { r = ia ? await respuestaIA(pais, d) : respuestaMotor(pais, txt, d); }
  catch (err) {
    const c = err?.code, parcial = err?.text ? visibleIA(err.text) : '';
    // Si Claude no puede responder ahora (topes de gasto, servidor sin clave o saturado), responde el motor sin conexión
    const AVISOS = { limite_jugador: 'Has enviado muchos mensajes con Claude esta hora', limite_dia: 'Se ha agotado el cupo de mensajes con Claude de hoy', saturado: 'Claude está saturado ahora mismo', no_disponible: 'Claude no está disponible', config: 'Claude no está disponible' };
    if (AVISOS[c] && !parcial) {
      if (c === 'no_disponible' || c === 'config') IA = null;
      r = respuestaMotor(pais, txt, d); aviso(`${AVISOS[c]}: responde el motor del juego`);
    } else r = { error: true, respuesta: c === 'cancelado' ? (parcial ? parcial + ' […]' : 'Has interrumpido la respuesta.')
      : c === 'rechazo' ? 'Este gobierno no contesta a ese mensaje. Prueba a decirlo de otra forma.'
      : (parcial ? parcial + ' […] ' : '') + 'La comunicación se ha cortado. Inténtalo de nuevo.' };
  }
  diploOcupado = false; diploCtl = null; diploVivo = ''; diploPais = null;
  d.msgs.push({ de: 'ellos', txt: String(r.respuesta || '…').slice(0, 1200), t: ahora(), error: !!r.error });
  if (!r.error) { d.rel = Math.max(-100, Math.min(100, d.rel + Math.max(-25, Math.min(25, Math.round(+r.relacion || 0))))); aplicaDecision(pais, r.decision, ia); }
  while (d.msgs.length > 60) d.msgs.shift();
  pintaDiplo(); snap();
}
// Acciones directas tuyas (no esperan respuesta para surtir efecto)
function accionDiplo(pais, a) {
  const d = diplo(pais), n = SOB.get(pais).nombre;
  if (a === 'guerra' && !S.guerra?.[pais] && !accionDiplo.ok) { confirma(`Declarar la guerra a ${n}`, `Declarar la guerra a ${esc(n)} hundirá vuestra relación y puede arrastrar a sus aliados. No se puede deshacer.`, 'Declarar la guerra').then(si => { if (si) { accionDiplo.ok = true; accionDiplo(pais, a); accionDiplo.ok = false; } }); return; }
  if (a === 'romper' && d.estado === 'alianza' && !accionDiplo.ok) { confirma(`Romper la alianza con ${n}`, `Vuestra relación caerá 30 puntos y ${esc(n)} lo recordará.`, 'Romper la alianza').then(si => { if (si) { accionDiplo.ok = true; accionDiplo(pais, a); accionDiplo.ok = false; } }); return; }
  if (a === 'guerra') { if (S.guerra?.[pais]) return; aviso(`Has declarado la guerra a ${n}`, 'malo'); guerra(pais); enviaDiplo(pais, `${SOB.get(S.jugador.pais).nombre} declara la guerra a ${n}.`); }
  else if (a === 'romper') { if (d.estado !== 'alianza') return; d.estado = 'paz'; d.rel = Math.max(-100, d.rel - 30); hecho(pais, 'ruptura_yo'); enviaDiplo(pais, `${SOB.get(S.jugador.pais).nombre} rompe su alianza con ${n}.`); }
}
// --- Energía: transferir capacidad eléctrica a un país o exigirle la suya (Miguel) ---
// El acuerdo queda en S.energia (MW; > 0 los recibes, < 0 los cedes) y cuenta en el presupuesto (mwNeto). Decide el juego, no el
// texto: vale igual con Claude y sin él. En guerra no hay intercambio, y si estalla una se cortan los acuerdos con ese país
const ENERG = COMB.energia;
let EN_ABRE = null;   // 'dar' | 'pedir' | 'vender': cantidades a la vista
let COMPRAN = false;   // la lista de posibles compradores, a la vista
const cedida = () => Object.values(S.energia || {}).reduce((s, v) => s + Math.max(0, -v), 0);
// Relación que se gana por ceder «mw» a un país: mucho al principio y cada vez menos, según el tamaño de su red
const relEnergia = (pais, mw) => Math.round(ENERG.rel_max * (1 - Math.exp(-mw / (ENERG.rel_mw + ENERG.rel_parte * mwEnPie(pais)))));
const topeEnergia = (pais, que) => { const ya = S.energia?.[pais] || 0;
  return que === 'dar' ? Math.min(mwEnPie(S.jugador.pais) * ENERG.max_transferir - cedida(), Math.max(1000, mwEnPie(pais)) + Math.min(0, ya)) : mwEnPie(pais) * ENERG.max_exigir - Math.max(0, ya); };
const cantidades = (pais, que) => ENERG.escalones_mw.filter(x => x <= topeEnergia(pais, que)).slice(-4);
// ¿Cede un país lo que le exiges? Pesan la relación, la alianza, quién es más fuerte, tus conquistas, lo castigado que esté y
// la parte de su red que le pides
function cedeEnergia(pais, mw) {
  const d = diplo(pais), P = MOTOR.perfil(pais), yo = S.jugador.pais, parte = (Math.max(0, S.energia?.[pais] || 0) + mw) / Math.max(1, mwEnPie(pais));
  if (parte > ENERG.max_exigir + 1e-6) return false;
  return d.rel * .5 + (d.estado === 'alianza' ? 25 : 0) + (power(SOB.get(yo)) - power(SOB.get(pais))) * .6 + Math.min(20, Object.values(S.conquistas || {}).filter(x => x === yo).length * 10)
    + (1 - soberania(pais)) * 60 - (P.orgullo ?? .5) * 25 - (P.riv.includes(yo) ? 15 : 0) - (d.traicion ? 15 : 0) - parte * 180 >= 0;
}
// --- Venta: el país paga cada año por los MW que le vendes (Miguel). Paga más cuanta menos energía tiene por habitante; compra como
// mucho una parte de su red (o lo que le falta para un mínimo por habitante) y sin pasar de una parte de su PIB
const VENTA = ENERG.vender;
function escasez(pais) {   // de 0 (le sobra) a 1 (le falta casi toda)
  const w = mwEnPie(pais) * 1e6 / Math.max(1, SOB.get(pais)?.poblacion || 1), [a, b] = VENTA.w_hab;
  return Math.max(0, Math.min(1, (b - w) / (b - a)));
}
const precioVenta = pais => Math.round(VENTA.usd_mw * (VENTA.factor[0] + (VENTA.factor[1] - VENTA.factor[0]) * escasez(pais)) / 1000) * 1000;
function demanda(pais) { const n = SOB.get(pais); return Math.min(Math.max(mwEnPie(pais) * VENTA.parte_red, (n.poblacion || 0) * VENTA.w_necesita / 1e6), (n.pib_usd || 0) * VENTA.pib_max / precioVenta(pais)); }
const topeVenta = pais => Math.min(mwEnPie(S.jugador.pais) * ENERG.max_transferir - cedida(), demanda(pais) - vendida(pais));
// ¿Te compra «mw»? Pesan la relación, la alianza y su necesidad; los rivales y los traicionados desconfían, y depender mucho de ti echa atrás
function compraEnergia(pais, mw) {
  const d = diplo(pais), P = MOTOR.perfil(pais), parte = (vendida(pais) + mw) / Math.max(1, demanda(pais));
  if (parte > 1 + 1e-6) return false;
  return 10 + d.rel * .5 + (d.estado === 'alianza' ? 25 : 0) + escasez(pais) * 25 - (P.orgullo ?? .5) * 8 - (P.riv.includes(S.jugador.pais) ? 20 : 0) - (d.traicion ? 20 : 0) - parte * 12 >= 0;
}
const netoVenta = (pais, mw) => mw * (precioVenta(pais) - ECO.usd_por_mw);   // lo que ganas de verdad: los MW vendidos dejan de contar en tu presupuesto
// Los países que te comprarían ahora mismo, del que más deja al que menos
function compradores() {
  mwTodos(); const yo = S.jugador.pais, L = [];
  for (const p of SOB.keys()) {
    if (p === yo || S.conquistas?.[p] || S.energia?.[p] > 0 || (S.energia?.[p] < 0 && !vendida(p)) || !['paz', 'alto', 'alianza'].includes(estadoDiplo(p))) continue;
    const t = topeVenta(p), mw = ENERG.escalones_mw.filter(x => x <= t && compraEnergia(p, x)).pop(); if (mw) L.push({ p, mw, neto: netoVenta(p, mw) });
  }
  return L.sort((a, b) => b.neto - a.neto).slice(0, 12);
}
function compradoresHTML() {
  const L = compradores(), libre = mwEnPie(S.jugador.pais) * ENERG.max_transferir - cedida(), V = Object.keys(S.ventaE || {}).filter(vendida);
  return `<h3>Vender energía</h3><p class="note">Puedes vender hasta la mitad de tu capacidad: te quedan ${fmtMW(Math.max(0, Math.round(libre)))}. Te pagan cada año; pagan más los países con menos energía por habitante.</p>
    ${V.length ? `<ul class="en-l en-v">${V.map(p => `<li><button data-venta="${p}"><span class="fl">${bandera(p)}</span><span><b>${esc(SOB.get(p).nombre)}</b><i>Te compra ${fmtMW(vendida(p))} · paga ${musd(vendida(p) * S.ventaE[p])} al año</i></span></button></li>`).join('')}</ul>` : ''}
    ${L.length ? `<p class="note">${V.length ? 'También comprarían' : 'Comprarían ahora'}:</p><ul class="en-l en-v">${L.map(({ p, mw, neto }) => `<li><button data-venta="${p}"><span class="fl">${bandera(p)}</span><span><b>${esc(SOB.get(p).nombre)}</b><i>Hasta ${fmtMW(mw)} · +${musd(neto)} al año</i></span></button></li>`).join('')}</ul>`
      : `<p class="note">${libre < ENERG.escalones_mw[0] ? 'No te queda capacidad que vender: construye centrales en la tienda.' : 'Ahora mismo nadie más te compraría energía: mejora tus relaciones.'}</p>`}`;
}
function energiaDiplo(pais, que, mw = 0) {
  const yo = S.jugador?.pais, est = estadoDiplo(pais); if (!yo || diploOcupado || !['paz', 'alto', 'alianza'].includes(est)) return;
  const d = diplo(pais), n = SOB.get(pais).nombre, E = S.energia ??= {}, ya = E[pais] || 0, usd = musd(mw * ECO.usd_por_mw), di = txt => d.msgs.push({ de: 'yo', txt, t: ahora() });
  let caso, rel, menos, pago = '';
  if (que === 'vender') {
    const v = vendida(pais); if (ya > 0 || (ya < 0 && !v) || !(mw > 0) || mw > topeVenta(pais) + 1e-6) return;
    di(`Les ofrecemos ${fmtMW(mw)} de nuestra capacidad eléctrica a cambio de ${musd(mw * precioVenta(pais))} al año.`);
    if (compraEnergia(pais, mw)) {
      const usdMw = precioVenta(pais), neto = netoVenta(pais, mw); pago = musd(mw * usdMw); (S.ventaE ??= {})[pais] = (v * (S.ventaE[pais] || 0) + mw * usdMw) / (v + mw); E[pais] = ya - mw;
      caso = 'compra'; rel = v ? 0 : VENTA.rel;   // solo al firmar: si no, se ganaría relación vendiendo a trocitos
      hecho(pais, 'energia_vende'); aviso(`${n} te compra ${fmtMW(mw)} por ${pago} al año: ${musd(neto)} más al año en tu presupuesto`, 'bueno');
    } else { menos = ENERG.escalones_mw.filter(x => x < mw && compraEnergia(pais, x)).pop(); caso = menos ? 'compra_menos' : 'no_compra'; rel = 0; aviso(`${n} no quiere comprarte ${fmtMW(mw)}`, 'malo'); }
  } else if (que === 'dar') {
    if (vendida(pais) || ya > 0 || !(mw > 0) || mw > topeEnergia(pais, 'dar') + 1e-6) return;
    rel = Math.max(1, relEnergia(pais, mw - ya) - relEnergia(pais, -ya)); E[pais] = ya - mw; caso = 'recibe'; hecho(pais, 'energia_da');
    di(`Les transferimos ${fmtMW(mw)} de nuestra capacidad eléctrica.`); aviso(`Transfieres ${fmtMW(mw)} a ${n}: ${usd} menos al año en tu presupuesto`, 'bueno');
  } else if (que === 'pedir') {
    if (ya < 0 || !(mw > 0)) return;
    const X = ENERG.exigir, ali = est === 'alianza'; di(`Exigimos que nos transfieran ${fmtMW(mw)} de su capacidad eléctrica.`);
    if (cedeEnergia(pais, mw)) { E[pais] = ya + mw; caso = 'cede'; rel = -(ali ? X.acepta_aliado : X.acepta); hecho(pais, 'energia_cede'); aviso(`${n} te transfiere ${fmtMW(mw)}: ${usd} más al año en tu presupuesto`, 'bueno'); }
    else { caso = ya ? 'mas' : 'niega'; rel = -(ali ? X.niega_aliado : X.niega); menos = ENERG.escalones_mw.filter(x => x < mw && cedeEnergia(pais, x)).pop(); hecho(pais, 'energia_niega'); aviso(`${n} se niega a transferirte ${fmtMW(mw)}`, 'malo'); }
  } else if (que === 'fin' && ya) {
    const v = vendida(pais), cobro = v && musd(v * S.ventaE[pais]); mw = Math.abs(ya); cortaEnergia(pais);
    if (v) { caso = 'corta_venta'; rel = -VENTA.romper; hecho(pais, 'energia_corta'); di(`Dejamos de venderles energía: recuperamos ${fmtMW(mw)}.`); aviso(`Dejas de vender energía a ${n}: recuperas ${fmtMW(mw)} y dejas de cobrar ${cobro} al año`); }
    else if (ya < 0) { caso = 'retira'; rel = -relEnergia(pais, mw) - ENERG.retirar; hecho(pais, 'energia_retira'); di(`Dejamos de transferirles energía: recuperamos ${fmtMW(mw)}.`); aviso(`Dejas de transferir energía a ${n}: recuperas ${fmtMW(mw)}`); }
    else { caso = 'renuncia'; rel = ENERG.retirar; hecho(pais, 'energia_renuncia'); di(`Renunciamos a la energía que nos transfieren (${fmtMW(mw)}).`); aviso(`Renuncias a la energía de ${n} (${fmtMW(mw)})`); }
  } else return;
  d.rel = Math.max(-100, Math.min(100, d.rel + rel)); EN_ABRE = null;
  d.msgs.push({ de: 'ellos', txt: MOTOR.energia({ ai: pais, yo, jugador: S.jugador.nombre, caso, mw: fmtMW(mw), menos: menos && fmtMW(menos), pago, d }), t: ahora() });
  while (d.msgs.length > 60) d.msgs.shift();
  pintaDiplo(); if (!$('tienda').hidden) pintaTienda(); dirty = true; snap();
}
// Botones de energía de la conversación: transferir o exigir y, si ya hay acuerdo, ampliarlo o darlo por terminado
function energiaBotones(pais) {
  const ya = S.energia?.[pais] || 0, b = (en, t) => `<button class="sec" data-en="${en}" ${en === 'fin' ? '' : `aria-expanded="${EN_ABRE === en}"`} ${diploOcupado ? 'disabled' : ''}>${t}</button>`;
  const otros = EN_ABRE === 'vender' ? '<button class="sec" data-compran>Ver otros compradores</button>' : '';
  if (vendida(pais)) return b('vender', 'Vender más energía') + b('fin', 'Dejar de vender energía') + otros;
  return (ya ? '' : b('vender', 'Vender energía') + otros) + (ya <= 0 ? b('dar', ya ? 'Transferir más energía' : 'Transferir energía') : '') + (ya >= 0 ? b('pedir', ya ? 'Exigir más energía' : 'Exigir energía') : '') + (ya ? b('fin', ya < 0 ? 'Dejar de transferir energía' : 'Renunciar a su energía') : '');
}
function energiaPanel(pais) {
  const ya = S.energia?.[pais] || 0, n = esc(SOB.get(pais).nombre), v = vendida(pais);
  const hay = ya ? `<p class="note">${v ? `Vendes ${fmtMW(v)} a ${n}: te paga ${musd(v * S.ventaE[pais])} al año.` : ya < 0 ? `Transfieres ${fmtMW(-ya)} a ${n}: ${musd(-ya * ECO.usd_por_mw)} menos al año en tu presupuesto.` : `${n} te transfiere ${fmtMW(ya)}: ${musd(ya * ECO.usd_por_mw)} más al año en tu presupuesto.`}</p>` : '';
  if (EN_ABRE === 'vender' && (v || !ya)) {
    const pr = precioVenta(pais), t = topeVenta(pais), L = ENERG.escalones_mw.filter(x => x <= t).slice(-4);
    return `${hay}<div class="dl-en"><b>¿Cuánta capacidad vendes a ${n}?</b>
    <span>Paga ${musd(pr)} al año por MW${escasez(pais) > .6 ? ': le falta energía' : ''}. La cifra de cada botón ya descuenta lo que esa capacidad deja de aportar a tu presupuesto. Puede negarse si la relación es mala o es demasiada.</span>
    <div>${L.map(x => `<button class="pri" data-mw="${x}" aria-label="Vender ${fmtMW(x)}">${fmtMW(x)}<small>+${musd(netoVenta(pais, x))}/año</small></button>`).join('') || `<i>${mwEnPie(S.jugador.pais) * ENERG.max_transferir - cedida() < ENERG.escalones_mw[0] ? 'No te queda capacidad que vender: construye centrales en la tienda.' : v ? 'Ya le vendes toda la que puede comprar.' : 'No puede permitirse comprar energía.'}</i>`}</div></div>`;
  }
  if (!EN_ABRE || EN_ABRE === 'vender' || (EN_ABRE === 'dar' ? v || ya > 0 : ya < 0)) return hay;
  const L = cantidades(pais, EN_ABRE), dar = EN_ABRE === 'dar';
  return `${hay}<div class="dl-en"><b>${dar ? `¿Cuánta capacidad transfieres a ${n}?` : `¿Cuánta capacidad exiges a ${n}?`}</b>
    <span>${dar ? `Tienes ${fmtMW(Math.round(mwNeto(S.jugador.pais)))}. Lo que transfieras deja de contar en tu presupuesto y mejora la relación.` : `Tiene ${fmtMW(Math.round(mwNeto(pais)))}. Exigir empeora la relación, acepte o no; cuanto más pidas, más fácil es que se niegue.`}</span>
    <div>${L.map(x => `<button class="pri" data-mw="${x}" aria-label="${dar ? 'Transferir' : 'Exigir'} ${fmtMW(x)}">${fmtMW(x)}<small>${dar ? '−' : '+'}${musd(x * ECO.usd_por_mw)}/año</small></button>`).join('') || `<i>${dar ? 'No te queda capacidad que transferir: construye centrales en la tienda.' : ya ? 'No se le puede exigir más: ya te transfiere una cuarta parte de su capacidad.' : 'Apenas tiene centrales: no hay nada que exigirle.'}</i>`}</div></div>`;
}
// Filas de la ficha de país sobre la energía pactada (enPanel)
function filasEnergia(id) {
  const E = S.jugador && S.energia || {}, L = Object.entries(E); if (!L.length) return '';
  if (!esMio(id)) return !E[id] ? '' : E[id] > 0 ? row('Te transfiere', fmtMW(E[id])) : row(vendida(id) ? 'Te compra' : 'Recibe de ti', fmtMW(-E[id]));
  return L.map(([p, v]) => row(`${v > 0 ? 'Recibes de' : vendida(p) ? 'Vendes a' : 'Transfieres a'} ${esc(SOB.get(p)?.nombre || p)}`, `<span class="dif ${v > 0 ? 'mas' : 'menos'}">${v > 0 ? '+' : '−'}${fmtMW(Math.abs(v))}</span>`)).join('') + row('Capacidad disponible', fmtMW(Math.round(mwNeto(id))));
}
// De momento no se escriben mensajes: se elige uno de estos (Miguel). Con ESCRIBIR = true vuelve el campo de texto
const ESCRIBIR = false;
const SUGERENCIAS = {
  paz: [['Proponer una alianza', 'Propongo una alianza entre nuestros países.'], ['Pacto de no agresión', 'Propongo un pacto de no agresión entre nuestros países.'], ['Ofrecer cooperación', 'Queremos estrechar la cooperación y el comercio con ustedes.'], ['Proponer una cumbre', 'Propongo una cumbre entre nuestros gobiernos.'],
    ['Amenazar', 'Si no atienden nuestras exigencias, atacaremos.'], ['Declarar la guerra', null, 'guerra']],
  alto: [['Proponer la paz', 'Propongo firmar la paz definitiva.'], ['Canjear prisioneros', 'Proponemos un canje de prisioneros.'], ['Enviar ayuda humanitaria', 'Queremos enviar ayuda humanitaria a su población.'],
    ['Amenazar', 'Si no atienden nuestras exigencias, reanudaremos el ataque.'], ['Declarar la guerra', null, 'guerra']],
  alianza: [['Reforzar la alianza', 'Reafirmamos nuestra alianza y nuestro compromiso con ustedes.'], ['Ampliar el comercio', 'Queremos ampliar el comercio y las inversiones entre nuestros países.'], ['Proponer una cumbre', 'Propongo una cumbre entre nuestros gobiernos.'], ['Romper la alianza', null, 'romper']],
  guerra: [['Proponer un alto el fuego', 'Propongo un alto el fuego inmediato.'], ['Proponer la paz', 'Propongo poner fin a la guerra y firmar la paz.'], ['Canjear prisioneros', 'Proponemos un canje de prisioneros.'], ['Abrir un corredor humanitario', 'Propongo abrir un corredor humanitario para la población civil.'],
    ['Exigir la rendición', 'Exijo su rendición incondicional.']],
};
function abreDiplo(pais) { if (pais && SOB.has(pais) && pais !== S.jugador?.pais) S.diploSel = pais; $('diplo').hidden = false; pintaDiplo(); }
function pintaDiplo() {
  const el = $('diplo'), yo = S.jugador?.pais; if (el.hidden || !yo) return;
  const borrador = $('dTxt')?.value || '';
  const sel = S.diploSel && SOB.has(S.diploSel) && S.diploSel !== yo ? S.diploSel : null;
  const abiertos = new Set([...Object.keys(S.diplo || {}).filter(p => S.diplo[p].msgs.length), ...Object.keys(S.guerra || {}), ...(SOB.get(yo).fronteras || [])].filter(p => SOB.has(p) && p !== yo && !S.conquistas?.[p]));
  const chip = p => `<button class="dl-c${p === sel ? ' on' : ''}" data-pais="${p}"><span class="fl">${bandera(p)}</span>${esc(SOB.get(p).nombre)}${S.diplo?.[p]?.nuevo ? `<em>${S.diplo[p].nuevo}</em>` : ''}<i class="e-${estadoDiplo(p)}"></i></button>`;
  if (sel) COMPRAN = false;
  let conv = COMPRAN ? compradoresHTML() : '<p class="note dl-vacio">Elige un país o búscalo para empezar una conversación.</p><div class="dl-sug"><button class="sec" data-compran>¿Quién me compraría energía?</button></div>';
  if (sel) {
    if (diplo(sel).nuevo) { diplo(sel).nuevo = 0; pintaNuevos(); }
    const d = diplo(sel), est = estadoDiplo(sel), n = SOB.get(sel), pc = (d.rel + 100) / 2;
    const sug = SUGERENCIAS[est] || [], conEnergia = ['paz', 'alto', 'alianza'].includes(est);
    const P = MOTOR.perfil(sel), cs = MOTOR.conflictosDe(sel).filter(c => typeof MOTOR.lado(c, sel) === 'number').map(c => c.nombre);
    conv = `<div class="dl-cab"><span class="fl">${bandera(sel)}</span><div><b>${esc(n.nombre)}</b><span class="e-${est}">${ESTADOS[est] || est}</span></div>
        <div class="dl-rel" title="Relación: ${d.rel} (de −100 a 100)"><span>Relación ${d.rel > 0 ? '+' : ''}${d.rel}</span><div class="meter"><i style="width:${pc}%"></i></div></div></div>
      ${P.g || cs.length ? `<p class="note dl-ctx">${esc(P.g)}${cs.length ? ` Implicado en ${esc(cs.join(', '))}.` : ''}</p>` : ''}
      <div class="dl-msgs" id="dMsgs">${d.msgs.map(m => `<div class="dm ${m.de}${m.error ? ' err' : ''}">${esc(m.txt)}</div>`).join('') || `<p class="note">Aún no habéis hablado. ${orgsComunes(yo, sel).filter(o => o.tipo !== 'organizacion_global').map(o => o.id).slice(0, 5).join(', ') ? 'Compartís: ' + esc(orgsComunes(yo, sel).filter(o => o.tipo !== 'organizacion_global').map(o => o.id).slice(0, 6).join(', ')) + '.' : ''}</p>`}
        ${diploOcupado && diploPais === sel ? (diploVivo ? `<div class="dm ellos" id="dVivo">${esc(diploVivo)}</div>` : '<div class="dm ellos esc" id="dVivo"><i></i><i></i><i></i></div>') : ''}</div>
      ${est === 'rendido' || est === 'conquistado' ? '' : `<div class="dl-sug">${diploCtl && diploPais === sel ? '<button class="sec" data-acc="parar">Detener la respuesta</button>' : ''}${sug.map(([t, msg, acc]) => `<button class="sec" ${acc ? `data-acc="${acc}"` : `data-msg="${esc(msg)}"`} ${diploOcupado ? 'disabled' : ''}>${t}</button>`).join('')}${conEnergia ? energiaBotones(sel) : ''}</div>${conEnergia ? energiaPanel(sel) : ''}${ESCRIBIR ? `
      <form class="dl-f" id="dForm"><input id="dTxt" maxlength="600" placeholder="Escribe a ${esc(n.nombre)}…" autocomplete="off" ${diploOcupado ? 'disabled' : ''}><button class="pri" ${diploOcupado ? 'disabled' : ''}>Enviar</button></form>` : ''}`}`;
  }
  el.innerHTML = `${CERRAR}<h2>Diplomacia</h2>
    <p class="note dl-modo">Cada gobierno responde según su situación real a diciembre de 2026: sus guerras, alianzas, rivales y posturas.${conClaude() ? ' Con Claude, cada respuesta tarda unos segundos.' : ''}${IA ? ` <label class="dl-ia" title="Claude responde en el papel de cada gobierno; sin él responde al instante el motor del juego"><input type="checkbox" class="sw" id="dIA" ${S.diploIA !== false ? 'checked' : ''}> Con Claude</label>` : ''}</p>
    <input type="search" id="dBus" list="ql" placeholder="Hablar con un país…" aria-label="Buscar país para hablar">
    <div class="dl-lista">${[...abiertos].map(chip).join('')}</div>
    <div class="dl-conv">${conv}</div>`;
  const m = $('dMsgs'); if (m) m.scrollTop = m.scrollHeight;
  if ($('dTxt')) { $('dTxt').value = borrador; if (!diploOcupado && sel && !TACTIL) $('dTxt').focus({ preventScroll: true }); }   // en móvil, sin abrir el teclado
}
$('diplo').addEventListener('click', e => {
  if (e.target.closest('.cerrar')) { $('diplo').hidden = true; return; }
  const c = e.target.closest('[data-pais]'); if (c) { S.diploSel = c.dataset.pais; EN_ABRE = null; pintaDiplo(); return; }
  if (e.target.closest('[data-compran]')) { S.diploSel = null; EN_ABRE = null; COMPRAN = true; pintaDiplo(); return; }
  const ve = e.target.closest('[data-venta]'); if (ve) { S.diploSel = ve.dataset.venta; EN_ABRE = 'vender'; pintaDiplo(); $('diplo').querySelector('.dl-en')?.scrollIntoView({ block: 'nearest' }); return; }
  const en = e.target.closest('[data-en]'), mw = e.target.closest('[data-mw]');
  if (mw && S.diploSel && EN_ABRE) return energiaDiplo(S.diploSel, EN_ABRE, +mw.dataset.mw);
  if (en && S.diploSel) { if (en.dataset.en === 'fin') return energiaDiplo(S.diploSel, 'fin'); EN_ABRE = EN_ABRE === en.dataset.en ? null : en.dataset.en; pintaDiplo(); $('diplo').querySelector('.dl-en')?.scrollIntoView({ block: 'nearest' }); return; }
  const b = e.target.closest('[data-msg],[data-acc]'); if (!b || !S.diploSel) return;
  if (b.dataset.acc === 'parar') { diploCtl?.abort(); return; }
  if (b.dataset.acc) accionDiplo(S.diploSel, b.dataset.acc); else enviaDiplo(S.diploSel, b.dataset.msg);
});
$('diplo').addEventListener('submit', e => { e.preventDefault(); const v = $('dTxt').value; $('dTxt').value = ''; if (S.diploSel) enviaDiplo(S.diploSel, v); });
$('diplo').addEventListener('change', e => { if (e.target.id === 'dIA') { S.diploIA = e.target.checked; snap(); pintaDiplo(); return; } if (e.target.id === 'dBus') { const p = buscar(e.target.value); if (p && p.id !== S.jugador?.pais) { S.diploSel = p.id; pintaDiplo(); } } });
$('diploBtn').onclick = () => { const el = $('diplo'); el.hidden = !el.hidden; if (!el.hidden) pintaDiplo(); };

// ---------- Ayuda y recorrido de la primera partida ----------
const TUTO = [
  ['Bienvenido, comandante', 'Diriges las fuerzas armadas de tu país en el mundo de diciembre de 2026. Gana conquistando países o reuniendo aliados; pierdes si tu país se rinde. Este recorrido dura un minuto.', null],
  ['Tus unidades', 'Los iconos con tu bandera son tuyos. <b>Clic</b> selecciona un grupo, <b>⇧ + clic</b> añade otro y <b>⇧ + arrastrar</b> dibuja un recuadro. Si un icono reúne varios tipos, se seleccionan todos y en el panel eliges con cuál te quedas. <b>Ctrl + 1…9</b> guarda la selección y <b>1…9</b> la recupera. En «Militar» están todas: pulsa un tipo («Aviones de combate») para seleccionarlo y verlo en el mapa.', 'milBtn'],
  ['Órdenes', 'Con unidades seleccionadas, <b>clic derecho</b> en el mapa las mueve; si es una de tus bases, se trasladan allí. Para atacar a <b>una unidad enemiga</b> (un barco, unos tanques…), haz clic en ella: tus unidades la perseguirán hasta destruirla; si no tienes nada seleccionado, verás quién puede hacerlo. En el panel de órdenes: <b>Atacar</b> también vale para un punto del mapa (o <b>Lanzar</b>, los misiles), defender, ocultarse y volver a base. Si atacan tu país, las unidades cercanas <b>acuden solas</b> a defenderlo.', null],
  ['Tienda y economía', 'Tu presupuesto de defensa entra poco a poco en tus fondos y crece con tus centrales eléctricas y tus conquistas. En la tienda eliges qué comprar y <b>dónde se entrega</b>; lo que está en camino sale a la izquierda con su barra de progreso. También puedes construir <b>centrales eléctricas</b> donde elijas.', 'tiendaBtn'],
  ['Diplomacia', 'Habla con cualquier país eligiendo un mensaje: alianzas, paz, amenazas o <b>energía</b> (véndele capacidad eléctrica, transfiérela o exígele la suya). Si atacas a alguien, <b>sus aliados reaccionan</b>: unos ofrecen mediar y otros te dan un ultimátum.', 'diploBtn'],
  ['El tiempo', '<b>Espacio</b> pausa el juego: puedes dar órdenes con calma y se cumplen en cuanto lo reanudas. El botón ×1 cambia la velocidad (×2, ×5, ×10). Nada más lo detiene: en las batallas y ante cualquier suceso <b>el tiempo sigue</b>.', 'relojBox'],
  ['Registro y ayuda', 'La <b>campana</b> guarda todo lo que pasa; pulsa un suceso para ir a él. El botón <b>?</b> abre la ayuda y repite este recorrido. La partida <b>se guarda sola</b> en este navegador. ¡Suerte!', 'regBtn'],
];
if (TACTIL) {   // en pantallas táctiles, los pasos que hablan de ratón y teclado cambian
  TUTO[1][1] = 'Los iconos con tu bandera son tuyos. <b>Toca</b> un grupo para seleccionarlo y <b>mantén pulsado</b> otro para añadirlo. Si un icono reúne varios tipos, se seleccionan todos y en el panel eliges con cuál te quedas; los iconos pequeños de debajo dicen qué más hay dentro. En «Militar» están todas: toca un tipo («Aviones de combate») para seleccionarlo y verlo en el mapa.';
  TUTO[2][1] = 'Con unidades seleccionadas, <b>mantén pulsado el mapa</b> para moverlas allí; si es una de tus bases, se trasladan. Para atacar a <b>una unidad enemiga</b> (un barco, unos tanques…), tócala: la perseguirán hasta destruirla; si no tienes nada seleccionado, verás quién puede hacerlo. En el panel de órdenes: <b>Atacar</b> también vale para un punto del mapa (o <b>Lanzar</b>, los misiles), defender, ocultarse y volver a base. Si atacan tu país, las unidades cercanas <b>acuden solas</b> a defenderlo. <b>Tocar</b> cualquier cosa del mapa te dice qué es.';
  TUTO[5][1] = 'El botón de pausa para el juego: puedes dar órdenes con calma y se cumplen en cuanto lo reanudas. ×1 cambia la velocidad (×2, ×5, ×10). Nada más lo detiene: en las batallas y ante cualquier suceso el tiempo sigue, y el móvil vibra para avisarte.';
  TUTO[6][1] = 'La <b>campana</b> guarda todo lo que pasa; toca un suceso para ir a él. Las ventanas se cierran con su ✕ o deslizándolas hacia abajo. En el menú <b>Mapa</b> tienes la ayuda (desde la que se repite este recorrido), la música y el sonido. La partida <b>se guarda sola</b> en este navegador. Añade el juego a la pantalla de inicio para jugar a pantalla completa. ¡Suerte!';
}
let tutoPaso = 0;
function tutorial(on = true, paso = 0) {
  document.querySelectorAll('.resalta').forEach(e => e.classList.remove('resalta'));
  if (!on) { $('tuto').hidden = true; try { localStorage.setItem('gw.tuto', '1'); } catch {} return; }
  tutoPaso = Math.max(0, Math.min(TUTO.length - 1, paso)); const [t, txt, id] = TUTO[tutoPaso];
  $('tuto').innerHTML = `<span class="tu-n">${tutoPaso + 1} de ${TUTO.length}</span><b>${t}</b><p>${txt}</p><div class="acc"><button class="sec" data-tu="fin">Saltar</button>${tutoPaso ? '<button class="sec" data-tu="-1">Anterior</button>' : ''}<button class="pri" data-tu="1">${tutoPaso === TUTO.length - 1 ? 'Empezar' : 'Siguiente'}</button></div>`;
  $('tuto').hidden = false; if (id) $(id)?.closest('.box')?.classList.add('resalta');
}
$('tuto').addEventListener('click', e => { const b = e.target.closest('[data-tu]'); if (!b) return; if (b.dataset.tu === 'fin' || (b.dataset.tu === '1' && tutoPaso === TUTO.length - 1)) tutorial(false); else tutorial(true, tutoPaso + +b.dataset.tu); });
function pintaAyuda() {
  $('ayuda').innerHTML = `${CERRAR}<h2>Ayuda</h2>
    ${TACTIL ? `<h3>Gestos</h3><dl class="ay-t">
      <dt>Tocar</dt><dd>Selecciona un grupo, abre una instalación o un país (su nombre) y te dice qué hay en ese punto</dd><dt>Mantener pulsado un grupo</dt><dd>Lo añade o lo quita de la selección</dd><dt>Varios tipos</dt><dd>Los botones del panel de órdenes dejan solo uno (p. ej. las fragatas)</dd>
      <dt>Tocar una unidad enemiga</dt><dd>Con unidades seleccionadas, la atacan; sin ellas, muestra cuáles de las tuyas pueden hacerlo</dd><dt>Mantener pulsado el mapa</dt><dd>Mueve lo seleccionado allí; sobre una base tuya, se traslada</dd><dt>Arrastrar</dt><dd>Gira el globo</dd><dt>Pellizcar</dt><dd>Acerca o aleja</dd>
      <dt>Militar</dt><dd>Todas tus unidades: toca un tipo para seleccionarlo y verlo en el mapa; la flecha enseña dónde está cada grupo</dd>
      <dt>Cerrar una ventana</dt><dd>Su ✕, deslizarla hacia abajo desde arriba o «Atrás». En el móvil se ve una ventana cada vez: al cerrarla vuelve la que había debajo</dd>
      <dt>Barra de batalla</dt><dd>Tócala para ver el detalle y las bajas; «Ver» centra el combate</dd></dl>
      <p class="note">Para jugar a pantalla completa, añade el juego a la pantalla de inicio (en iPhone: Compartir → Añadir a pantalla de inicio). Esa versión guarda su propia partida, aparte de la de Safari.</p>` : `<h3>Ratón y teclado</h3><dl class="ay-t">
      <dt>Clic</dt><dd>Selecciona unidades, instalaciones o un país (pulsando su nombre)</dd><dt>⇧ + clic</dt><dd>Añade o quita grupos de la selección</dd>
      <dt>⇧ + arrastrar</dt><dd>Selecciona con un recuadro</dd><dt>Varios tipos</dt><dd>Los botones del panel de órdenes dejan solo uno (p. ej. las fragatas)</dd><dt>Clic en un enemigo</dt><dd>Con unidades seleccionadas, atacan a esa unidad; sin ellas, muestra cuáles de las tuyas pueden hacerlo</dd><dt>Clic derecho</dt><dd>Mueve lo seleccionado; sobre un enemigo, lo ataca; sobre una base tuya, se traslada allí</dd>
      <dt>Ctrl + 1…9</dt><dd>Guarda la selección como grupo</dd><dt>1…9</dt><dd>Recupera ese grupo (dos veces: lo centra en el mapa)</dd>
      <dt>Espacio</dt><dd>Pausa o reanuda. Las órdenes que des en pausa se cumplen en cuanto reanudas</dd><dt>Esc</dt><dd>Cierra lo último abierto o cancela la orden</dd><dt>+ / − y flechas</dt><dd>Zoom y desplazamiento</dd></dl>`}
    <h3>Cómo se juega</h3><ul class="ay-l">
      <li><b>Objetivos</b>: victoria militar (conquista países) o diplomática (reúne aliados); los tienes en la ficha de tu país.</li>
      <li><b>Combate</b>: cada unidad tiene vida, ataque, alcance y munición; las batallas van en tiempo real, como el resto del juego (con ×2, ×5 o ×10 van más deprisa). Si atacas un punto del mapa, tus unidades disparan a todo lo que tienen a tiro; si atacas a una unidad concreta, van a por ella, la persiguen y solo le disparan a ella.</li>
      <li><b>Defensa del país</b>: si atacan tu territorio, acuden solas todas las unidades que tienen al atacante en su radio de acción y pueden dañarlo (cazas, ${fmt(CU.aviones_combate.accion_km)} km; helicópteros y drones, ${fmt(CU.helicopteros_ataque.accion_km)}; tanques, ${fmt(CU.tanques.accion_km)}; tropas, ${fmt(CU.efectivos_activos.accion_km)}; barcos, hasta ${fmt(CU.destructores.accion_km)}). Al acabar vuelven a su puesto. No acuden las ocultas ni las que estén moviéndose o atacando por orden tuya, y si durante el ataque les das una orden, te obedecen a ti.</li>
      <li><b>Misiles antisubmarinos</b>: se compran en la tienda y se lanzan desde tierra contra un submarino enemigo que tengas a la vista (acerca barcos o aviones para descubrirlo). Uno basta para hundir un submarino convencional; para uno nuclear hacen falta dos.</li>
      <li><b>Defensa antiaérea</b>: las baterías de la tienda derriban solas los misiles, cazas y helicópteros enemigos que entran en su alcance (el círculo azul al seleccionarlas). Contra un misil nuclear intercontinental, una sola batería falla más de la mitad de las veces: junta varias en tus ciudades.</li>
      <li><b>Drones</b>: se compran en packs de 50. Son baratos: cada ${porTanque(CU.drones)} destruyen un tanque, aunque hacen poco daño a tropas, ciudades e instalaciones. Las tropas y los tanques no pueden derribarlos; sí pueden los cazas, los barcos con defensa antiaérea y las bases aéreas. Sueltan sus dos cargas en una hora de juego y vuelven a su base a rearmarse.</li>
      <li><b>Energía</b>: tus centrales eléctricas suben tu presupuesto. Puedes construir más desde la tienda, en tu país o en los conquistados. También puedes <b>venderla</b>: el botón «Vender» de la tienda enseña qué países te la comprarían y cuánto pagarían al año. En Diplomacia puedes además transferirla gratis para mejorar vuestra relación, o exigir la suya: ceden mejor los amigos y los más débiles, y la relación empeora aunque acepten. La guerra corta estos acuerdos.</li>
      <li><b>Partida guardada</b>: se guarda sola en este navegador; al volver, pulsa «Continuar partida» y sigue donde la dejaste (el tiempo no corre mientras no juegas). Hay una sola: empezar otra la sustituye, y se pierde si borras los datos del navegador.</li>
      <li><b>Soberanía</b>: un país se rinde al perder el 85 % de sus fuerzas e instalaciones; entonces puedes conquistarlo.</li>
      <li><b>Niebla de guerra</b>: solo ves lo que alcanzan tus unidades y tus satélites; nunca las cifras militares ajenas.</li>
      <li><b>Enemigos</b>: los países en guerra contigo contraatacan por su cuenta, y los nucleares pueden responder con sus armas.</li></ul>
    <div class="acc"><button class="pri" data-tu-ver>Ver el recorrido</button></div>`;
}
$('ayuda').addEventListener('click', e => { if (e.target.closest('.cerrar')) $('ayuda').hidden = true; else if (e.target.closest('[data-tu-ver]')) { $('ayuda').hidden = true; tutorial(true, 0); } });
$('ayudaMBtn').onclick = () => { menu(null); $('ayuda').hidden = false; pintaAyuda(); };
$('ayudaBtn').onclick = () => { const el = $('ayuda'); el.hidden = !el.hidden; if (!el.hidden) pintaAyuda(); };

// ---------- Paneles movibles ----------
// Cualquier panel o popup se arrastra desde cualquier punto (en pantallas táctiles, desde su franja superior).
// Hasta moverse 5 px sigue siendo un clic normal; si se arrastra, el clic se anula para no activar el botón de debajo.
// La posición se guarda por panel (el popup de partida, por modo) y doble clic en una zona libre lo devuelve a su sitio.
const MOVIBLES = ['info', 'ficha', 'obra', 'instFicha', 'batalla', 'leg', 'partida', 'capas', 'fuerzas', 'rendicion', 'tienda', 'diplo', 'reaccion', 'registro', 'ayuda', 'enCamino'];
const NO_ARRASTRA = 'input:not([type=checkbox]):not([type=radio]),select,textarea,[contenteditable]';
const POS = (() => { try { return JSON.parse(localStorage.getItem('gw.pos')) || {}; } catch { return {}; } })();
const clavePos = el => el.id === 'partida' ? 'partida-' + modo : el.id;
const guardaPos = () => { try { localStorage.setItem('gw.pos', JSON.stringify(POS)); } catch {} };
// Origen del bloque contenedor: la ventana para los paneles fijos, el menú para los desplegables
const origen = el => getComputedStyle(el).position === 'fixed' ? { left: 0, top: 0 } : el.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
function ponPos(el, x, y) {
  const s = el.style, o = origen(el), w = el.offsetWidth, h = el.offsetHeight, M = 6;
  // Siempre dentro de la ventana: si el panel no cabe entero, al menos su parte superior queda visible
  x = Math.max(M - o.left, Math.min(innerWidth - M - o.left - w, x));
  y = Math.max(M - o.top, Math.min(innerHeight - M - o.top - Math.min(h, innerHeight - 2 * M), y));
  s.left = x + 'px'; s.top = y + 'px'; s.right = s.bottom = 'auto'; s.transform = 'none'; s.margin = '0';
}
function quitaPos(el) {
  const s = el.style;
  if (el.id !== 'instFicha') s.left = s.top = '';   // la ficha de instalación vuelve a abrirse junto a lo que pulses
  s.right = s.bottom = s.transform = s.margin = '';
  delete el.dataset.movido;
}
// Coloca el panel en la posición que eligió el usuario (o la suya por defecto)
function colocar(el) {
  const p = !MOVIL.matches && POS[clavePos(el)];   // en móvil, cada panel en su sitio (la posición guardada es la del escritorio)
  if (!p) return quitaPos(el);
  el.dataset.movido = '1';
  if (!el.hidden && el.offsetWidth) ponPos(el, p.x, p.y);
}
let arrastre = null;
function anulaClic() {
  const f = e => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', f, true); setTimeout(() => removeEventListener('click', f, true), 0);
}
for (const id of MOVIBLES) {
  const el = $(id); el.classList.add('mov');
  el.addEventListener('pointerdown', e => {
    if (MOVIL.matches || e.button !== 0 || e.target.closest(NO_ARRASTRA)) return;   // en móvil van en su sitio: deslizar hacia abajo las cierra
    const r = el.getBoundingClientRect();
    if (e.pointerType === 'touch' && e.clientY - r.top > 30) return;            // en táctil, el resto del panel se desplaza
    if (e.offsetX > el.clientWidth && e.target === el) return;                  // barra de desplazamiento
    const o = origen(el);
    arrastre = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, px: r.left - o.left, py: r.top - o.top, ya: false };
  });
}
addEventListener('pointermove', e => {
  const a = arrastre; if (!a || e.pointerId !== a.id) return;
  const dx = e.clientX - a.x0, dy = e.clientY - a.y0;
  if (!a.ya) {
    if (Math.hypot(dx, dy) < 5) return;
    a.ya = true; document.body.classList.add('arrastrando'); getSelection()?.removeAllRanges();
  }
  ponPos(a.el, a.px + dx, a.py + dy);
});
function sueltaPanel(e) {
  const a = arrastre; if (!a || e.pointerId !== a.id) return;
  arrastre = null;
  if (!a.ya) return;
  document.body.classList.remove('arrastrando');
  a.el.dataset.movido = '1';
  POS[clavePos(a.el)] = { x: parseFloat(a.el.style.left), y: parseFloat(a.el.style.top) }; guardaPos();
  if (e.type === 'pointerup') anulaClic();
}
addEventListener('pointerup', sueltaPanel); addEventListener('pointercancel', sueltaPanel);
addEventListener('dblclick', e => {
  const el = e.target.closest?.('.mov');
  if (!el || e.target.closest('button,a,label,' + NO_ARRASTRA) || !POS[clavePos(el)]) return;
  delete POS[clavePos(el)]; guardaPos(); quitaPos(el);
});
// Al mostrarse, cambiar de tamaño o redimensionar la ventana, el panel se recoloca para no salirse
const roPaneles = new ResizeObserver(ents => { for (const { target } of ents) if (target.dataset.movido && arrastre?.el !== target) colocar(target); });
for (const id of MOVIBLES) roPaneles.observe($(id));
addEventListener('resize', () => { for (const id of MOVIBLES) if ($(id).dataset.movido) colocar($(id)); });
for (const id of MOVIBLES) if (id !== 'partida') colocar($(id));
MOVIL.addEventListener('change', () => { for (const id of MOVIBLES) if (id !== 'partida') colocar($(id)); });

// ---------- Móvil: barra de iconos inferior ----------
// Los botones son los mismos que en el escritorio: se cambian de sitio al entrar o salir del tamaño móvil (misma condición que en el CSS)
const SITIOS = [['tiendaBtn', 'supM', 'lupaBtn'], ['regBtn', 'supM', 'lupaBtn'], ['ayudaBtn', 'supM', 'lupaBtn'], ['mapaBtn', 'navM', 'paisBtn'], ['milBtn', 'navM', 'paisBtn'], ['diploBtn', 'navM', 'paisBtn']].map(([id, dest, antes]) => {
  const el = $(id).closest('.menu') || $(id), marca = document.createComment(id); el.before(marca); return { el, marca, dest, antes };
});
function acomoda() {
  menu(null); buscador(false);
  for (const { el, marca, dest, antes } of SITIOS) MOVIL.matches ? $(dest).insertBefore(el, $(antes)) : marca.after(el);
  pintaReloj(true); posPartida();
}
function buscador(abre) { $('buscaBox').classList.toggle('abierto', abre); $('lupaBtn').setAttribute('aria-expanded', abre); if (abre) { menu(null); $('tienda').hidden = $('diplo').hidden = true; $('q').focus(); } }
$('lupaBtn').onclick = () => buscador(!$('buscaBox').classList.contains('abierto'));
$('buscaX').onclick = () => buscador(false);
for (const id of ['q', 'reg']) $(id).addEventListener('change', () => buscador(false));
addEventListener('pointerdown', e => { if (!e.target.closest('#buscaBox,#lupaBtn')) buscador(false); });
$('vistaBtn').onclick = () => setView(S.view === 'pol' ? 'rel' : 'pol');
$('paisBtn').onclick = () => { if (!S.jugador) return; $('tienda').hidden = $('diplo').hidden = true; S.infoOff = false; select(S.jugador.pais, true); };
// En móvil los paneles comparten sitio: al abrir uno se cierran los demás, y su botón queda marcado
const PANELES = { tienda: 'tiendaBtn', diplo: 'diploBtn', capas: 'mapaBtn', fuerzas: 'milBtn', registro: 'regBtn', ayuda: 'ayudaBtn' };
const GRANDES = new Set(['tienda', 'diplo', 'registro', 'ayuda']);   // en la misma esquina: solo uno abierto a la vez
const obsPaneles = new MutationObserver(ms => {
  const ult = ms.filter(m => m.oldValue !== null && !m.target.hidden).pop()?.target;
  for (const [p, b] of Object.entries(PANELES)) {
    if ((MOVIL.matches || (GRANDES.has(p) && GRANDES.has(ult?.id))) && ult && $(p) !== ult && !$(p).hidden) $(p).hidden = true;
    $(b).setAttribute('aria-expanded', !$(p).hidden);
  }
});
for (const p in PANELES) obsPaneles.observe($(p), { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
MOVIL.addEventListener('change', acomoda);

// ---------- Móvil: una sola ventana a la vez ----------
// En móvil solo se ve la última ventana abierta; las de debajo quedan tapadas (clase «tapada») y vuelven al cerrar la de
// arriba. Si abres tú una ventana, los avisos que hubiera (reacciones, rendición) se cierran: lo que dicen sigue en
// Diplomacia, en el registro y en la ficha del país. Un aviso nuevo cierra el anterior. Mientras apuntas un objetivo, la
// ficha de órdenes no se tapa. Toda ventana se cierra con su ✕, deslizándola hacia abajo desde arriba o con «Atrás».
const AVISOS_V = new Set(['reaccion', 'rendicion']);
const HOJAS = ['info', 'ficha', 'obra', 'instFicha', 'reaccion', 'rendicion', ...Object.keys(PANELES)];
const hojaT = new Map(); let toqueT = -1e9;
addEventListener('pointerdown', () => { toqueT = performance.now(); }, true);
addEventListener('keydown', () => { toqueT = performance.now(); }, true);
const abierta = id => !$(id).hidden;
function cierraHoja(id) {
  if (Object.values(MENUS).includes(id)) return menu(null);
  if (id === 'ficha' && apuntando) { apuntar(false); pintaOrdenes(); return; }   // primero se cancela el objetivo (como Esc)
  $(id).querySelector('.cerrar')?.click();   // cada ventana se cierra con su propio botón (la derrota no tiene: no se cierra)
}
function hojaArriba() {
  const vis = HOJAS.filter(abierta); if (!vis.length) return null;
  if (apuntando && abierta('ficha')) return 'ficha';
  if (abierta('obra')) return 'obra';   // eligiendo dónde construir
  return vis.reduce((a, b) => (hojaT.get(b) || 0) > (hojaT.get(a) || 0) ? b : a);
}
function ordenaHojas() {
  const top = MOVIL.matches ? hojaArriba() : null;
  for (const id of HOJAS) $(id).classList.toggle('tapada', !!top && id !== top && abierta(id));
  document.body.classList.toggle('con-hoja', !!top);
  marcaAtras(!!top || !$('confirma').hidden || !$('tuto').hidden);
}
const obsHojas = new MutationObserver(ms => {
  const t = performance.now(), nuevas = [];
  for (const m of ms) {
    const id = m.target.id; if (!HOJAS.includes(id) || m.target.hidden || nuevas.includes(id)) continue;
    // nueva: acaba de aparecer, o se ha repintado por algo que has tocado (los avisos, siempre que se repintan)
    if (m.type === 'attributes' ? m.attributeName === 'hidden' && m.oldValue !== null : AVISOS_V.has(id) || t - toqueT < 1000) nuevas.push(id);
  }
  nuevas.sort((a, b) => AVISOS_V.has(a) - AVISOS_V.has(b));   // si a la vez sale un aviso y se repinta una ventana, el aviso queda arriba
  nuevas.forEach((id, i) => {
    hojaT.set(id, t + i * .001);
    if (MOVIL.matches) for (const v of AVISOS_V) if (v !== id && abierta(v) && !nuevas.includes(v)) cierraHoja(v);
  });
  ordenaHojas();
});
for (const id of HOJAS) obsHojas.observe($(id), { attributes: true, attributeFilter: ['hidden', 'class'], attributeOldValue: true, childList: true });
const obsCapas = new MutationObserver(() => ordenaHojas());
for (const id of ['confirma', 'tuto']) obsCapas.observe($(id), { attributes: true, attributeFilter: ['hidden'] });
MOVIL.addEventListener('change', ordenaHojas);
// «Atrás» del sistema (Android o el gesto de volver): cierra la ventana de arriba en lugar de salir del juego. Se apunta
// una entrada en el historial mientras haya alguna abierta (no dentro de un marco, como el artefacto de Claude)
const EN_MARCO = (() => { try { return window.top !== window; } catch { return true; } })();
let atras = false, atrasIgnora = false;
function marcaAtras(hay) {
  if (EN_MARCO || !MOVIL.matches) return;
  if (hay && !atras) { history.pushState({ gw: 'ventana' }, ''); atras = true; }
  else if (!hay && atras && !atrasIgnora) { atrasIgnora = true; history.back(); }   // cerrada con su ✕: se quita la entrada
}
addEventListener('popstate', () => {
  if (atrasIgnora) { atrasIgnora = false; atras = false; ordenaHojas(); return; }
  if (!atras) return;
  atras = false;
  if (confirmaFin) confirmaFin(false); else if (!$('tuto').hidden) tutorial(false); else { const top = hojaArriba(); if (top) cierraHoja(top); }
  ordenaHojas();   // si queda otra abierta, vuelve a apuntar la entrada
});
// Deslizar hacia abajo desde la parte de arriba de una ventana la cierra (como las hojas de iOS y Android)
const DESLIZA = HOJAS.map(id => '#' + id).join();
let desliz = null;
document.addEventListener('touchstart', e => {
  if (!MOVIL.matches || e.touches.length !== 1) return;
  const el = e.target.closest?.(DESLIZA), t = e.touches[0];
  if (!el || e.target.closest('button,a,input,select,textarea') || t.clientY - el.getBoundingClientRect().top > 46) return;
  desliz = { el, y0: t.clientY, dy: 0 };
}, { passive: true });
document.addEventListener('touchmove', e => {
  const d = desliz; if (!d) return;
  d.dy = Math.max(0, e.touches[0].clientY - d.y0);
  if (d.dy > 6) { if (e.cancelable) e.preventDefault(); Object.assign(d.el.style, { transition: 'none', translate: `0 ${d.dy}px`, opacity: Math.max(.3, 1 - d.dy / 320) }); }
}, { passive: false });
function sueltaDesliz() {
  const d = desliz; if (!d) return; desliz = null;
  const el = d.el; el.style.transition = 'translate .2s ease, opacity .2s ease';
  if (d.dy > 70) cierraHoja(el.id);
  el.style.translate = el.style.opacity = '';
  setTimeout(() => { el.style.transition = ''; }, 250);
}
document.addEventListener('touchend', sueltaDesliz); document.addEventListener('touchcancel', sueltaDesliz);
// Zona libre del mapa en móvil: bajo lo de arriba (barra, batalla, cartel), sobre la ventana abierta abajo (o la barra de
// iconos) y, en horizontal, a la izquierda de la columna de ventanas. En escritorio, entre la barra y la ficha de órdenes
function zonaLibre() {
  let x1 = innerWidth, y0 = 0, y1 = innerHeight;
  if (!MOVIL.matches) return { x1, y0: document.querySelector('.bar').getBoundingClientRect().bottom, y1: ficha.hidden ? y1 : Math.max(ficha.getBoundingClientRect().top, y1 * .4) };
  const vis = e => e && !e.hidden && e.offsetHeight > 0 && !e.classList.contains('tapada');
  y0 = Math.max(document.querySelector('.bar').getBoundingClientRect().bottom, ...['batalla', 'senal'].map($).filter(vis).map(e => e.getBoundingClientRect().bottom));
  for (const e of [...HOJAS, 'navM'].map($).filter(vis)) { const r = e.getBoundingClientRect(); if (r.left > innerWidth * .35) x1 = Math.min(x1, r.left); else y1 = Math.min(y1, r.top); }
  return { x1, y0, y1 };
}
// Centra el mapa en un punto; en móvil, en el centro de la zona libre
function verEn(lon, lat, zoom, z = MOVIL.matches && zonaLibre()) {
  if (z) {
    const { x1, y0, y1 } = z, a = (fitDist() - R) / zoom, gpp = 2 * a * Math.tan(deg(FOV / 2)) / innerHeight / R * 180 / Math.PI;   // grados por píxel a ese zoom
    if (y1 - y0 > 80) lat = Math.max(-85, Math.min(85, lat + ((y0 + y1) / 2 - innerHeight / 2) * gpp));
    if (x1 > 160) lon -= (x1 / 2 - innerWidth / 2) * gpp / Math.max(.2, Math.cos(deg(lat)));
  }
  animateTo({ lon, lat, zoom });
}
// En el móvil o la tableta, al salir de la app (otra app, pantalla bloqueada) el tiempo se congela y sigue al volver: si no,
// al volver se resolvía de golpe, en una sola actualización, todo lo ocurrido mientras tanto. No es una pausa del jugador
let congelado = false;
document.addEventListener('visibilitychange', () => {
  if (!(TACTIL || MOVIL.matches) || !TJ || !S.jugador) return;
  if (document.hidden) { if (!TJ.pausa) { congelado = true; TJ.t = ahora(); TJ.pausa = true; } }
  else if (congelado) { congelado = false; tAncla = performance.now(); TJ.pausa = false; pintaReloj(true); }
  pantallaEncendida();
});
// Pantalla encendida mientras corre el tiempo (en táctiles): un juego en tiempo real no debe apagarse a mitad de una batalla
async function pantallaEncendida() {
  const f = pantallaEncendida, quiere = (TACTIL || MOVIL.matches) && !!S.jugador && !!TJ && !TJ.pausa && !document.hidden;
  if (f.pide || !navigator.wakeLock) return;
  try {
    f.pide = true;
    if (quiere && !f.b) { f.b = await navigator.wakeLock.request('screen'); f.b.addEventListener('release', () => { f.b = null; }); }
    else if (!quiere && f.b) { const b = f.b; f.b = null; await b.release(); }
  } catch {} finally { f.pide = false; }
}
addEventListener('pointerdown', () => pantallaEncendida(), true);
// La barra de batalla, el cartel de sonido y los avisos se apilan bajo la barra de arriba sin taparse (variables CSS)
const roArriba = new ResizeObserver(() => {
  const st = document.documentElement.style, h = id => $(id).dataset.movido ? 0 : $(id).offsetHeight;
  st.setProperty('--batH', (h('batalla') ? h('batalla') + 6 : 0) + 'px'); st.setProperty('--senH', (h('senal') ? h('senal') + 6 : 0) + 'px');
});
roArriba.observe($('batalla')); roArriba.observe($('senal'));

// ---------- Errores y memoria gráfica ----------
// Un error interno se apunta una vez en el registro (para poder diagnosticarlo) sin interrumpir la partida. Si el móvil se
// queda sin memoria gráfica, se avisa y se intenta recuperar la vista sin perder la partida
const errVistos = new Set();
function errorInterno(m) { const t = String(m || 'desconocido').slice(0, 140); if (errVistos.has(t) || errVistos.size > 20) return; errVistos.add(t); try { aviso('Error interno: ' + t + ' (si se repite, recarga la página)'); } catch {} }
addEventListener('error', e => errorInterno(e.message));
addEventListener('unhandledrejection', e => errorInterno(e.reason?.message || e.reason));
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); try { aviso('El dispositivo se ha quedado sin memoria gráfica: recuperando el mapa…', 'malo'); } catch {} });
canvas.addEventListener('webglcontextrestored', () => { dirty = true; try { aviso('Mapa recuperado', 'bueno'); } catch {} });

// ---------- Partida guardada y estado conservado entre versiones ----------
// Una sola partida, automática y en este navegador (localStorage, «gw.partida»): se guarda cada GUARDA_MS mientras se juega,
// justo después de cada orden o suceso (snap) y al salir de la página. Va el estado S entero salvo lo temporal (las claves que
// empiezan por «_»: cachés y referencias de la batalla) y con la fecha del último paso de la simulación: mientras no se juega,
// el tiempo no corre. FORMATO: súbelo si un cambio hace incompatibles las partidas anteriores (p. ej. si cambia el orden de
// ciudades, aeropuertos, puertos o centrales, porque su id es la posición en la lista)
const FORMATO = 1, GUARDA_MS = 10000, SESION = Math.random().toString(36).slice(2);
let guardaT = 0, guardaMs = 0, guardaOK = false, guardaLlena = false;
const lee = k => { try { return localStorage.getItem(k); } catch { return null; } };
function guarda() {
  clearTimeout(guardaT); guardaT = 0;
  if (!guardaOK || modo !== 'fin' || !S.jugador || !TJ || S.derrota) return;
  const s = lee('gw.partida.s');   // qué pestaña tiene la partida: si la has seguido en otra, esta no debe pisarla
  if (s && s !== SESION) { guardaOK = false; aviso('Has seguido la partida en otra pestaña: en esta ya no se guarda', 'malo'); return; }
  const ini = performance.now();
  const p = { v: FORMATO, app: V, guardada: Date.now(), sob: soberania(S.jugador.pais), S: { ...S, tiempo: { ...TJ, t: tPrev || ahora(), pausa: TJ.pausa && !congelado } }, log: LOG.slice(0, 100) };
  try { localStorage.setItem('gw.partida', JSON.stringify(p, (k, v) => k[0] === '_' ? undefined : typeof v === 'number' && v < 1 && v > -1 && k < 3 && k !== '' ? Math.round(v * 1e7) / 1e7 : v)); guardaLlena = false; guardaMs = performance.now() - ini; }
  catch { if (!guardaLlena) { guardaLlena = true; aviso('No se ha podido guardar la partida: el navegador no tiene espacio', 'malo'); } }
}
function tomaPartida() {   // esta pestaña pasa a ser la dueña de la partida guardada
  try { localStorage.setItem('gw.partida.s', SESION); guardaOK = true; guarda(); }
  catch { guardaOK = false; if (!window.claude) aviso('Este navegador no deja guardar la partida: se perderá al cerrar la página', 'malo'); }
}
function borraPartida() { try { localStorage.removeItem('gw.partida'); } catch {} }
// La partida guardada; null si no hay y { mala: true } si está dañada o es de un formato anterior
function partidaGuardada() {
  const j = lee('gw.partida'); if (!j) return null;
  try {
    const p = JSON.parse(j), s = p.S;
    return p.v === FORMATO && SOB.has(s.jugador.pais) && s.tiempo.t > 0 && s.ejercito.g.every(g => CU[g.k]) ? p : { mala: true };
  } catch { return { mala: true }; }
}
const HACE = new Intl.RelativeTimeFormat('es-ES', { numeric: 'auto' });
const hace = ms => { const m = Math.round(ms / 6e4); return m < 1 ? 'ahora mismo' : m < 60 ? HACE.format(-m, 'minute') : m < 1440 ? HACE.format(-Math.round(m / 60), 'hour') : HACE.format(-Math.round(m / 1440), 'day'); };
function pintaGuardada() {   // tarjeta «Continuar partida» del popup de inicio; devuelve si hay una partida que continuar
  const el = $('pGuar'), p = modo === 'fin' ? null : partidaGuardada(); el.hidden = !p; if (!p) return false;
  if (p.mala) { el.innerHTML = '<p class="note">Hay una partida guardada, pero es de una versión anterior del juego o está dañada y no se puede continuar.</p>'; return false; }
  const { jugador: j, tiempo: t } = p.S;
  el.innerHTML = `<div class="pguar"><span class="rd-fl">${bandera(j.pais)}</span><div><b>${esc(SOB.get(j.pais).nombre)}</b><span>Comandante ${esc(j.nombre)}</span>
    <span>${esc(FECHA.format(t.t))} · día ${fmt(diaDe(t.t) - diaDe(t.inicio) + 1)}</span><span>Soberanía ${fmt(Math.floor(p.sob * 100))} %</span><span>Guardada ${hace(Date.now() - p.guardada)}</span></div></div>
    <button class="pri" data-continuar>Continuar partida</button>`;
  return true;
}
function continuar() {
  const p = partidaGuardada(); if (!p?.S) return modoPartida('inicio');
  try {
    for (const k of Object.keys(S)) if (!(k in p.S)) delete S[k];
    Object.assign(S, p.S); for (const G of Object.values(S.guerra || {})) G.ult ??= -Infinity;   // JSON no tiene infinitos
    parar(); SEL.clear(); CANT = 0; DEST = {}; TI_BASE = null; $('reaccion').hidden = $('rendicion').hidden = true;
    LOG.length = 0; LOG.push(...(p.log || [])); logNuevos = 0; pintaRegBtn();
    aplicaEstado(); pintaOrdenes(); tomaPartida();
  } catch (e) {   // la copia guardada no se toca: se puede volver a intentar al recargar
    S.jugador = null; TJ = null; modoPartida('inicio'); errorInterno(e.message);
    $('pAviso').textContent = 'No se ha podido recuperar la partida. Recarga la página para volver a intentarlo.';
  }
}
PT.addEventListener('click', e => { if (e.target.closest('[data-continuar]')) continuar(); });
setInterval(guarda, GUARDA_MS);
document.addEventListener('visibilitychange', () => { if (document.hidden) guarda(); });
addEventListener('pagehide', guarda);
function snap() {
  window.claude?.hot?.snapshot?.(() => ({ ...S, tiempo: TJ && { ...TJ, t: ahora() } }));
  guardaT ||= setTimeout(guarda, Math.max(800, guardaMs * 150));   // si guardar cuesta (guerra larga, móvil), se espacia
}
// Pone los controles, el mapa y la partida según S (al arrancar y al continuar una partida guardada)
function aplicaEstado() {
  if (typeof S.sel !== 'string') S.sel = 0;
  $('cUrb').checked = S.urb; $('cInd').checked = S.ind; $('cRoads').checked = S.roads; $('cEn').checked = !!S.energy; $('cRiv').checked = S.riv; $('cAir').checked = S.air; $('cPort').checked = S.port; $('cSky').checked = S.skyOn; $('cLab').checked = S.labels; $('cCity').checked = !!S.cities;
  acomoda(); setView(S.view); syncLayers(); resize(); select(S.sel, false);
  // La partida empieza pidiendo nombre y país, salvo que ya haya una en curso (recarga del artefacto)
  if (!SOB.has(S.jugador?.pais)) S.jugador = null;
  reponCentrales(); if (S.conquistas && Object.keys(S.conquistas).length) aplicaConquistas();
  for (const p in S.enemigos || {}) guarnicion(p);   // partidas de antes de numerar las guarniciones
  if (S.jugador && S.tiempo) { iniciarTiempo(S.tiempo); iniciarNiebla(); iniciarDiplomacia(); } // el reloj y lo descubierto siguen donde estaban
  pintaYo(); pintaNuevos(); pintaVel(); pintaMusica(); pintaFoco(); $('cSon').checked = S.sonido !== false; modoPartida(S.jugador ? 'fin' : 'inicio');
}
function start(d) {
  Object.assign(S, d || {}); aplicaEstado(); $('load').remove(); if (S.jugador) tomaPartida();
  let last = 0, lastU = 0, lastE = 0;
  renderer.setAnimationLoop(now => {
    if (anim) anim(now); inercia(now); if (now - lastE > 30) { lastE = now; tickEjercito(); } subeNiebla(now); pintaBatalla(now); pintaEfectos(now); pintaSatelites(); pintaVuelos();
    if (dirty || now - last > 250) { updateTiles(); last = now; }
    renderer.render(scene, camera);
    // Al mover el mapa se repinta todo; si solo se mueven las unidades (en marcha o en círculo), solo ellas y a unas 30 veces por segundo
    if (dirty) { drawLabels(); dirty = movido = false; lastU = now; }
    else if ((movido || ORBITA) && now - lastU > 30) { movido = false; lastU = now; drawUnits(innerWidth, innerHeight, camera.position.clone().normalize()); }
  });
}
// Solo para pruebas (abre la página con ?debug): estado y posición en pantalla de una longitud/latitud
if (/[?&]debug\b/.test(location.search)) window.__gw = {
  // Iconos quietos: a cuántos px (del escalón de zoom) y km de su sitio real queda el más apartado de cada sitio
  iconos: () => ['mio', 'ene'].flatMap(c => (REP[c]?.L || []).map(s => { const H = s.pila ? [[0, 0]] : huecosDe(s, s.fo || FORMA), px = Math.max(0, ...H.map(([x, y]) => Math.hypot(x + s.o[0], y + s.o[1]))); return { c, mar: !!s.mar, aa: !!s.aa, pila: !!s.pila, k: [...s.t.keys()], px: Math.round(px / KI), km: Math.round(px / ESC * RT) }; })),
  S, soberania, instMax, suelo: (x, y) => { const uv = pickUV(x, y); return uv ? idAt(...uv).z : null; }, mirar: (lon, lat, zoom) => { parar(); S.lon = lon; S.lat = lat; S.zoom = zoom; applyCam(); },
  pantalla: (lon, lat) => { const v = toXYZ(...lonLatToUV(lon, lat), .3).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; },
};
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
