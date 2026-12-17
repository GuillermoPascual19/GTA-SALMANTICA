# Salmántica

Salamanca en 3D en el navegador, con sus calles reales y sus nombres. Proyecto personal en desarrollo,
inspirado en los juegos de mundo abierto, con estilo y textos propios.

**Fase 1 (actual):** ciudad navegable alrededor de la Plaza Mayor, unos 2,2 × 2,2 km, con las Catedrales,
el Huerto de Calixto y Melibea y el Puente Romano dentro de la zona. Calles con su nombre, edificios con su
altura (cuando OSM la tiene), río, parques y plazas.

## Cómo funciona

1. `scripts/fetch-osm.mjs` descarga de OpenStreetMap (Overpass) todo lo que hay en la zona.
2. `scripts/build-city.mjs` lo convierte a metros locales y genera `public/city/city.json`.
3. La web (Vite + TypeScript + three.js) carga ese fichero y levanta la ciudad en el navegador.

La GitHub Action `.github/workflows/deploy.yml` hace los tres pasos en cada push y pull request, publica en
GitHub Pages solo desde `main`, y se repite cada lunes para recoger cambios de OSM.

## Ramas

- `dev`: rama de integración. Todo el trabajo entra aquí.
- Subramas de `dev` con el tipo de cambio delante: `dev-feat/NombreFuncionalidad` para funcionalidades
  nuevas y `dev-fix/NombreError` para correcciones (por ejemplo `dev-feat/CodeStructure`, `dev-fix/LintError`).
  Se fusionan en `dev` mediante pull request.
- `main`: producción. Es lo que se publica en GitHub Pages. Solo recibe cambios fusionando `dev`.

## En local

```bash
npm install
npm run data      # descarga OSM y genera la ciudad
npm run dev
```

Controles: arrastrar para mover, clic derecho para girar, rueda para zoom, teclas 1 a 4 para saltar a la
Plaza Mayor, la Catedral, el Huerto de Calixto y Melibea y el Puente Romano.

## Datos y licencias

- Datos de mapa © [colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright), licencia ODbL.
  El fichero generado `city.json` es una base de datos derivada y se distribuye también bajo ODbL.
- Tipografía Big Shoulders Display, licencia SIL Open Font License.
- Este proyecto no está afiliado a ningún videojuego comercial ni usa sus marcas, logotipos o recursos.
