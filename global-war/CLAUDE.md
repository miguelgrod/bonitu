# Global War — copia publicada en bonitu.es/global-war/

Juego de estrategia de conquista mundial sobre un globo 3D (Three.js), con diplomacia, ejército y economía.
**Esta carpeta es una copia generada: no la edites aquí.** El proyecto vive en `~/Dropbox/Claude/global-war`
(su `CLAUDE.md` y `docs/` explican todo) y se copia con:

```bash
cd ~/Dropbox/Claude/global-war
GW_API_URL=https://global-war.<subdominio>.workers.dev bash scripts/publicar-bonitu.sh
```

El script copia `web/` tal cual (borra lo que ya no exista, salvo este archivo) y, si se le da `GW_API_URL`, pone en
`index.html` la etiqueta `<meta name="gw-api">` con la dirección de la API. No hace commit ni push.

## Lo que no se ve en el código

- **La diplomacia con Claude no vive en Bonitu.** Es un Worker de Cloudflare aparte (`servidor/` y `wrangler.jsonc`
  del proyecto) que guarda la clave de la API de Anthropic y solo acepta peticiones de bonitu.es y www.bonitu.es.
  Sin `<meta name="gw-api">`, o si el Worker no responde, el chat usa el motor sin conexión del propio juego.
- **No se acopla a la infraestructura de Bonitu**: ni Supabase, ni GA4, ni GTM, ni Cookiebot. Así se puede sacar a
  otro dominio sin migraciones, como se hizo con Billions.
- **Datos personales:** con la API activa, el nombre que escribe el jugador y sus mensajes del chat diplomático se
  envían al Worker y de ahí a Anthropic para generar la respuesta (el Worker no los guarda). El resto (nombre, posición
  de los paneles) solo se guarda en el navegador (`localStorage`, claves `gw.*`). Como bonitu.es va dirigido a
  menores, ten en cuenta el RGPD antes de anunciar el juego.
- **Pesa unos 123 MB**, casi todo teselas del globo (`a/`). Ningún archivo pasa de 10 MB.
- Las URLs de `app.js` llevan `?v=NN` para invalidar cachés; el despliegue de Bonitu, además, invalida CloudFront.
