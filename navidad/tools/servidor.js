#!/usr/bin/env node
/**
 * servidor.js — Servidor web local mínimo para probar Navidad Izertis.
 *
 * Hace falta para DESCARGAR el árbol: si se abre index.html con doble clic
 * (file://), el navegador no deja leer las imágenes ni el vídeo del lienzo.
 * Sin dependencias. Solo escucha en este ordenador (127.0.0.1).
 *
 * Uso, desde la raíz del proyecto:
 *     node tools/servidor.js            → http://localhost:8080 (o el siguiente puerto libre)
 *     node tools/servidor.js 3000       → otro puerto
 *     node tools/servidor.js --abrir    → además abre la app en el navegador
 *
 * En macOS basta con hacer doble clic en «Abrir Navidad Izertis.command».
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const PUERTO_INICIAL = Number(args.find((a) => /^\d+$/.test(a))) || 8080;
const ABRIR = args.includes('--abrir');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
};

/**
 * Interpreta la cabecera Range ("bytes=inicio-fin", "bytes=inicio-" o "bytes=-últimos").
 * Safari la exige para reproducir vídeo y audio. Devuelve null si no hay rango
 * (o no se entiende) y 'invalido' si está fuera del archivo.
 */
function rangoPedido(cabecera, tamano) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecera || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let inicio;
  let fin;
  if (m[1] === '') {
    inicio = Math.max(0, tamano - Number(m[2]));
    fin = tamano - 1;
  } else {
    inicio = Number(m[1]);
    fin = m[2] === '' ? tamano - 1 : Math.min(Number(m[2]), tamano - 1);
  }
  return inicio <= fin && inicio < tamano ? { inicio, fin } : 'invalido';
}

function responder(pet, res) {
  if (pet.method !== 'GET' && pet.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(pet.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (ruta.endsWith('/')) ruta += 'index.html';
  const archivo = path.join(RAIZ, path.normalize(ruta));
  if (!archivo.startsWith(RAIZ + path.sep)) {
    res.writeHead(403).end(); // nada fuera de la carpeta del proyecto
    return;
  }

  fs.stat(archivo, (err, info) => {
    if (err || !info.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
      return;
    }
    const cabeceras = {
      'Content-Type': TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store', // así cada recarga ve los últimos cambios
      'Accept-Ranges': 'bytes',
    };
    const rango = rangoPedido(pet.headers.range, info.size);
    if (rango === 'invalido') {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
      return;
    }
    if (rango) {
      res.writeHead(206, {
        ...cabeceras,
        'Content-Range': `bytes ${rango.inicio}-${rango.fin}/${info.size}`,
        'Content-Length': rango.fin - rango.inicio + 1,
      });
    } else {
      res.writeHead(200, { ...cabeceras, 'Content-Length': info.size });
    }
    if (pet.method === 'HEAD') {
      res.end();
      return;
    }
    const flujo = fs.createReadStream(archivo, rango ? { start: rango.inicio, end: rango.fin } : {});
    flujo.on('error', () => res.destroy());
    flujo.pipe(res);
  });
}

/** Abre la URL en el navegador predeterminado del sistema. */
function abrirNavegador(url) {
  const [orden, argumentos] =
    process.platform === 'darwin' ? ['open', [url]]
      : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  execFile(orden, argumentos, () => {});
}

/** Arranca en el primer puerto libre a partir de PUERTO_INICIAL. */
function arrancar(puerto, intentos = 20) {
  const servidor = http.createServer(responder);
  servidor.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && intentos > 0) arrancar(puerto + 1, intentos - 1);
    else {
      console.error(`✖  No se pudo arrancar el servidor: ${err.message}`);
      process.exit(1);
    }
  });
  servidor.listen(puerto, '127.0.0.1', () => {
    const url = `http://localhost:${puerto}/`;
    console.log(`🎄 Navidad Izertis en ${url}`);
    console.log('   Deja esta ventana abierta mientras uses la app. Para terminar: Ctrl+C o cierra la ventana.');
    if (ABRIR) abrirNavegador(url);
  });
}

arrancar(PUERTO_INICIAL);
