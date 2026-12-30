# Bonitu — repositorio del sitio bonitu.es

Sitio estático personal de Miguel García (sin empresa detrás). Lo principal es
**Bonitu Plays**, un trivial educativo para niños de 5 a 8 años, pero el repo
aloja varios proyectos independientes que **no comparten código** entre sí.

## Mapa del repo

| Carpeta | Qué es | Contexto |
|---|---|---|
| `/` (index.html, js/, css/, src/) | **Bonitu Plays**: juego de 8 niveles | [docs/BONITU-PLAYS.md](docs/BONITU-PLAYS.md) |
| `recetario/` | **ZampiFood**: recetas para una dieta médica baja en FODMAP | [recetario/CLAUDE.md](recetario/CLAUDE.md) |
| `navidad/` | **Bonitu Navidad**: árbol de Navidad pixel art que se decora y se descarga, en bonitu.es/navidad/ | [navidad/CLAUDE.md](navidad/CLAUDE.md) |
| `global-war/` | **Global War**: juego de estrategia de conquista mundial sobre un globo 3D, en bonitu.es/global-war/. Es una copia generada desde su propio proyecto: no se edita aquí | [global-war/CLAUDE.md](global-war/CLAUDE.md) |
| `meca/` | **Meca**: juego de mecanografía para niños con estética de plataformas retro (bonitu.es/meca/) | [meca/CLAUDE.md](meca/CLAUDE.md) |
| `aviso-legal.html`, `privacidad.html`, `cookies.html` | Páginas legales de Bonitu Plays | — |
| `referencias/` | Imagen de referencia visual original del juego | — |

Antes de tocar un subproyecto, lee su documento de contexto.

**Billions** (quiz de cine) vivió en `billions/` hasta el 2026-08-24. Ahora
está en `github.com/miguelgrod/billions` y se publica en ganoyo.com. Aquí ya no
queda nada suyo, salvo la línea `billions/build/` en `.gitignore`.

## Despliegue: cada push a `main` publica en producción

`.github/workflows/deploy.yml`: push a `main` → `aws s3 sync . s3://bonituplay
--delete` (excluye `.git/`, `.github/` y `*.md`) → invalidación de CloudFront
`E3LRZQIIEJH24` en `/*`.

Consecuencias:

- **Todo lo que esté en el repo se sirve en público**, sea cual sea su carpeta,
  excepto los `.md`. Los archivos de trabajo solo quedan fuera si están en
  `.gitignore`.
- Antes de hacer commit, revisa `git status`. Hay material de trabajo pesado
  que solo queda fuera gracias a `.gitignore`: `recetario/assets/`,
  `recetario/ingredientes/` y los originales de `navidad/` (unos 100 MB). Si
  añades material de ese tipo, exclúyelo primero.
- No hay entorno de pruebas. Prueba en local antes de hacer push.
- No hagas push sin que Miguel lo pida. Si dice "publica", se refiere a
  desplegar (push a `main`), no a crear un Artifact.

## Convenciones

- **Sin build, sin npm, sin frameworks.** HTML, CSS y JS vanilla servidos tal cual.
  No introduzcas dependencias ni bundlers salvo petición explícita.
- **Idioma: español** en la interfaz, la documentación y los commits.
- **Commits** en español con el prefijo del subproyecto, como ya hacen
  `Recetario: …` y `Billions: …`. Los commits del juego son antiguos, están en
  inglés y no llevan prefijo. Si tocas el juego, usa `Bonitu Plays: …`.
- Probar en local: `python3 -m http.server 8080` desde la raíz y abrir
  http://localhost:8080 (o `/recetario/`).
- Las claves de Supabase, GA4, GTM y Cookiebot están escritas en el JS a
  propósito. Es un frontend estático y Supabase usa el rol `anon`. No las
  muevas a variables de entorno.

## Cosas que no se ven en el código

- El sitio va dirigido a menores. Cualquier cambio que recoja datos (nombre,
  puntuación, analítica) tiene implicaciones de RGPD; consulta
  `privacidad.html` y el apartado Legal de [docs/BONITU-PLAYS.md](docs/BONITU-PLAYS.md).
- Los subproyectos con destino propio no deben acoplarse a la infraestructura
  de Bonitu (Supabase, GA4, el bucket). Así se hizo con Billions para poder
  sacarlo sin migraciones.
