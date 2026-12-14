#!/bin/bash
# Doble clic en el Finder para abrir Navidad Izertis con un servidor local.
# Hace falta para descargar el árbol (abriendo index.html directamente, el
# navegador lo bloquea). Deja abierta esta ventana de Terminal mientras uses
# la app; ciérrala para terminar.

cd "$(dirname "$0")" || exit 1

# El Terminal abierto desde el Finder no siempre tiene Node en el PATH
for dir in /usr/local/bin /opt/homebrew/bin; do
  [ -x "$dir/node" ] && PATH="$dir:$PATH"
done

if command -v node >/dev/null 2>&1; then
  exec node tools/servidor.js --abrir
fi

echo "No se encuentra Node.js. Instálalo desde https://nodejs.org"
echo "o abre la carpeta en VS Code y usa la extensión Live Server."
read -r -p "Pulsa Intro para cerrar…"
