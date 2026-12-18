# Salmántica

Salamanca en 3D en el navegador: sus calles reales con su nombre, gente paseando, tráfico y los monumentos de
siempre. Un mundo abierto con estilo y textos propios, hecho con datos abiertos y sin instalar nada.

**Web:** https://guillermopascual19.github.io/GTA-SALMANTICA/

> Proyecto personal en desarrollo. No está afiliado a ningún videojuego comercial ni usa sus marcas,
> logotipos, tipografías o recursos.

## Qué se puede hacer

- **Pasear a pie** por unos 2,2 × 2,2 km alrededor de la Plaza Mayor, sin atravesar los edificios.
- **Vista aérea** para ver la ciudad desde arriba y saltar entre lugares.
- **Ver el nombre de cada calle** en la calle misma y la calle y el barrio en los que estás.
- **Visitar los imprescindibles:** Plaza Mayor, Catedral, Huerto de Calixto y Melibea y Puente Romano.
- **Cruzarte con la ciudad:** coches que siguen las calles reales respetando los sentidos únicos y peatones
  por aceras, calles peatonales y plazas.

### Controles

| Acción | Teclado y ratón | Móvil |
| --- | --- | --- |
| Andar | `W` `A` `S` `D` o flechas | Arrastrar en la mitad izquierda |
| Correr | `Mayús` | — |
| Girar la cámara | Arrastrar con el ratón; rueda para acercar | Arrastrar en la mitad derecha |
| Vista aérea / a pie | `V` | Botón «Vista aérea» |
| Ir a un lugar | `1` Plaza Mayor · `2` Catedral · `3` Huerto · `4` Puente Romano | Botones de la esquina |

## Cómo funciona

```
OpenStreetMap ──► scripts/fetch-osm.mjs ──► scripts/build-city.mjs ──► public/city/city.json ──► web (three.js)
   (Overpass)        descarga la zona         metros locales, alturas,        un solo fichero        ciudad, tráfico,
                                              monumentos, plazas, río                                peatones, HUD
```

| Parte | Ficheros | Qué hace |
| --- | --- | --- |
| Datos | `scripts/` | Descarga OSM de la zona y lo convierte a un JSON compacto en metros |
| Ciudad | `src/city.ts`, `src/textures.ts` | Calles, aceras, pasos de cebra, edificios, árboles y farolas; texturas generadas por código |
| Red viaria | `src/network.ts` | Grafo de calles para coches y para peatones a partir de OSM |
| Vida | `src/agents.ts` | Tráfico y peatones instanciados (una llamada de dibujo por tipo) |
| Jugador | `src/player.ts` | Personaje, animación y colisiones con las paredes |
| Rótulos y HUD | `src/labels.ts`, `src/main.ts` | Nombres de calle, calle y barrio actuales, cámaras y controles |

## Desarrollo en local

Requiere Node.js 22.

```bash
npm ci
npm run data      # descarga OSM y genera public/city/city.json
npm run dev       # http://localhost:5173
npm run build     # comprobación de tipos y compilación a dist/
```

## Ramas y publicación

- `main` es **producción**: cada cambio que llega a `main` se publica en GitHub Pages.
- `dev` es la rama de integración.
- Cada cambio se hace en una subrama de `dev` con el tipo delante: `dev-feat/NombreFuncionalidad` o
  `dev-fix/NombreError` (por ejemplo `dev-feat/CodeStructure`, `dev-fix/LintError`), y entra en `dev` por pull request.

La Action `.github/workflows/deploy.yml` compila todas esas ramas, publica solo desde `main` y se repite cada lunes
para recoger los cambios de OpenStreetMap.

## Privacidad

La web no recoge nada de quien la visita:

- Sin cookies, sin analíticas, sin publicidad y sin almacenamiento local.
- Sin peticiones a terceros: el código, los datos de la ciudad y la tipografía se sirven desde el propio sitio.
  Una política de seguridad de contenidos (CSP) impide cargar cualquier otra cosa.
- Los enlaces externos no envían la página de origen (`no-referrer`).

GitHub Pages, como cualquier alojamiento, registra datos técnicos de las visitas según su propia
[política de privacidad](https://docs.github.com/es/site-policy/privacy-policies/github-general-privacy-statement).

## Seguridad

- Web estática: no hay servidor, base de datos ni formularios.
- Dependencias mínimas (`three` y una tipografía), instaladas sin ejecutar scripts y auditadas en cada compilación.
- Acciones de GitHub fijadas por SHA, con permisos mínimos por trabajo; solo el despliegue puede escribir en Pages.
- Dependabot avisa cada semana de actualizaciones de dependencias y acciones.

Si encuentras un problema de seguridad, abre un aviso privado desde la pestaña *Security* del repositorio en lugar
de una issue pública.

## Datos y licencias

- Datos de mapa © [colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright), licencia ODbL.
  El fichero generado `city.json` es una base de datos derivada y se distribuye también bajo ODbL.
- Tipografía Big Shoulders Display, licencia SIL Open Font License.
- Modelos, texturas y personajes generados por código en este repositorio.
