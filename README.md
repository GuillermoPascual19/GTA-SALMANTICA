# Salmántica

Salamanca en 3D en el navegador: sus calles reales con su nombre, gente paseando, tráfico y los monumentos de
siempre. Un mundo abierto con estilo y textos propios, hecho con datos abiertos y sin instalar nada.

**Web:** https://guillermopascual19.github.io/GTA-SALMANTICA/

> Proyecto personal en desarrollo. No está afiliado a ningún videojuego comercial ni usa sus marcas,
> logotipos, tipografías o recursos.

## Qué se puede hacer

- **Pasear a pie** por unos 2,2 × 2,2 km alrededor de la Plaza Mayor, sin atravesar los edificios.
- **Vista aérea** para ver la ciudad desde arriba y saltar entre lugares.
- **Bajar a la calle desde el mapa**, como el muñequito de los mapas: arrastra el muñequito (o el coche) a cualquier
  punto, o pincha en el mapa y elige «a pie» o «en coche». Si el punto cae dentro de un edificio apareces en la
  calle más cercana; en coche, siempre sobre la calzada y en el sentido de la circulación.
- **Conducir:** tu coche aparece en la calzada más cercana, o súbete a uno del tráfico que tengas al lado.
- **Ver el nombre de cada calle** en la calle misma y la calle y el barrio en los que estás.
- **Visitar los imprescindibles:** Plaza Mayor, Catedral, Huerto de Calixto y Melibea y Puente Romano.
- **Jugar misiones** (tecla `M`): una ruta por los imprescindibles, una búsqueda de detalles escondidos en la
  piedra, dos contrarreloj (a pie y en coche) y viajes de taxi. Ver [Misiones](#misiones).
- **Cruzarte con la ciudad:** coches que siguen las calles reales respetando los sentidos únicos y peatones
  por aceras, calles peatonales y plazas. Si no les da tiempo a apartarse del coche, salen volando.

### Controles

| Acción | Teclado y ratón | Móvil |
| --- | --- | --- |
| Andar | `W` `A` `S` `D` o flechas | Arrastrar en la mitad izquierda |
| Correr | `Mayús` | — |
| Saltar | `Espacio` | Botón «Saltar» |
| Girar la cámara | Arrastrar con el ratón; rueda para acercar | Arrastrar en la mitad derecha |
| Vista aérea / a pie | `V` | Botón «Vista aérea» |
| Bajar a la calle (vista aérea) | Arrastrar el muñequito o el coche al mapa, o clic en el mapa | Igual, con el dedo |
| Subir / bajar del coche | `F` | Botón «Coche» |
| Conducir | `W` / `S` acelerar y frenar, `A` / `D` girar, `Espacio` freno de mano (derrape) | Arrastrar en la mitad izquierda; botón «Freno de mano» |
| Ir a un lugar | `1` Plaza Mayor · `2` Catedral · `3` Huerto · `4` Puente Romano | Botones de la esquina |
| Misiones | `M` abre el menú, `Esc` lo cierra | Botón «Misiones» |

### Misiones

| Misión | Tipo | Cómo se juega |
| --- | --- | --- |
| Salamanca imprescindible | Ruta | 7 paradas, de la Plaza Mayor al Puente Romano, con un dato de cada sitio al llegar. Sin tiempo, a pie o en coche. |
| Rana, astronauta y diablo | Búsqueda | La rana de la Universidad, el astronauta de la Catedral Nueva, la Cueva de Salamanca y la Casa de las Muertes, en cualquier orden. Solo se ve una zona de 40 m con una pista; el punto exacto aparece al entrar en ella. A pie. |
| Carrera de miradores | Contrarreloj a pie | Cuatro miradores del oeste del casco antiguo. Te lleva a la salida. |
| La vuelta a la ronda | Contrarreloj en coche | Ocho puntos por las rondas y el paseo del río. Te lleva a la salida, ya en el coche. |
| Taxi turístico | Taxi | Recoge a un cliente en un alojamiento cercano y llévalo a un monumento. Hay que parar el coche para que suba y baje. Cada viaje es distinto. |

- El objetivo se marca con una columna de luz y un anillo en el suelo; el panel muestra una flecha hacia él (respecto a
  la cámara), la distancia y el tiempo.
- Las paradas salen de los datos de OSM por su nombre y se llevan a la acera o la calzada más cercana; si un nombre
  desaparece de OSM se usa su posición aproximada.
- **Medallas** de las contrarreloj y el taxi: el tiempo del oro se calcula con la distancia en línea recta, un 35–40 %
  más por las calles y un ritmo medio (5,2 m/s corriendo, 12 m/s en coche); la plata es un 35 % más y el bronce,
  acabar dentro del límite. Son estimaciones: se ajustan en `PACE` de `src/missions.ts` si resultan fáciles o difíciles.
- En las contrarreloj y el taxi no valen atajos: la vista aérea y los saltos `1`–`4` las dan por perdidas. En las
  misiones sin tiempo sí se pueden usar.
- Los récords se guardan solo en este navegador (`localStorage`), sin servidor; si el navegador lo bloquea se juega
  igual sin guardar.

| Parte | Ficheros |
| --- | --- |
| Catálogo, colocación y reglas (sin DOM, con tests) | `src/missions.ts`, `tests/unit/web/missions.test.ts` |
| Menú, panel, avisos y marcador 3D | `src/missionHud.ts`, `index.html`, `src/style.css` |
| Prueba en Chrome | `tests/e2e/missions.spec.ts` |

## Cómo funciona

```
OpenStreetMap ──► scripts/fetch-osm.mjs ──────┐
   (Overpass)        calles, río, plazas      ├─► scripts/build-city.mjs ──► public/city/city.json     ──► web (three.js)
Catastro      ──► scripts/fetch-catastro.mjs ─┘    metros locales, alturas     public/city/catastro.json
   (INSPIRE)         huellas y plantas
IGN (MDT05)   ──► scripts/terrain.mjs ────────────────────────────────────► public/city/terrain.json
   (WCS)             relieve cada 8 m
```

Los datos solo se descargan durante la compilación. El navegador de quien visita la web nunca habla con
OpenStreetMap ni con el Catastro: recibe ficheros estáticos del propio sitio.

### Relieve

El suelo sale del modelo digital del terreno de 5 m del IGN (LiDAR), remuestreado a una rejilla de 8 m y con las
alturas relativas a la Plaza Mayor (unos 797 m; el Tormes queda unos 28 m más abajo). El WCS da metros enteros, así
que se suaviza un poco para que no haya escalones. En la web:

- bajo las calzadas y calles peatonales el relieve se alisa (`smoothUnderRoads` en `src/terrain.ts`): el MDT trae
  ondulaciones de decenas de centímetros en las calles que, con la interpolación cada 8 m, se notaban como baches
  al conducir. Con la ciudad real el cambio de pendiente típico cada 4 m de calzada baja de 0,6 % a 0,2 % (el 10 %
  peor, de 2,2 % a 0,7 %). Las laderas, los parques y el río no cambian;
- calles, aceras, plazas, parques y río se trocean y se apoyan sobre el terreno; el suelo base tiene un vértice en
  cada nodo del relieve, así el césped no asoma por calzadas y aceras;
- los puentes no siguen el cauce: su tablero va en recta entre las dos orillas;
- cada edificio arranca en el punto más bajo de su huella, así que nunca flota;
- jugador, coches (con su cabeceo en las cuestas), peatones, cámara, rótulos y el marcador del mapa siguen el suelo;
- la gravedad actúa sobre el jugador y su coche en esas mismas cuestas (ver Físicas).

Si el IGN no responde durante la compilación, la ciudad sale plana, como antes.

### Físicas

Motor propio en `src/physics.ts` (unos 3 KB comprimidos), no una librería. Rapier, cannon-es o Ammo resuelven
cuerpos rígidos 3D genéricos, pero este mundo es 2,5D: un campo de alturas (el relieve), tableros de puente y
miles de fachadas verticales. Con un motor genérico habría que convertir cada fachada en un cuerpo, cargar un
WASM de cientos de KB y pagar su coste en equipos modestos para obtener lo mismo. Las piezas:

- **Paso fijo**: cada frame se trocea en pasos de 1/90 s como mucho, así nada atraviesa paredes aunque bajen los
  FPS y el resultado no depende del equipo.
- **Personaje**: gravedad, salto (0,55 m, con margen para saltar justo al salir de un borde y para pulsar un poco
  antes de tocar el suelo), caída libre al salir de un puente o un muro, aterrizajes fuertes que frenan, y más
  lento cuesta arriba. Pisa la superficie más alta que tenga bajo los pies, así que puede pasar por debajo de un
  puente sin "subirse" al tablero.
- **Coche**: la velocidad es un vector (inercia). Los neumáticos solo anulan μ·g de velocidad lateral, así que
  entrar pasado en una curva abre la trazada. El derrape empieza con el freno de mano y el volante girado (o
  frenando a fondo en plena curva), se sostiene con gas y volante a unos 40°, admite contravolante y se endereza
  al soltar; conserva la velocidad en vez de cruzar el coche y dejarlo parado. La gravedad tira
  en las cuestas reales del MDT (en las suaves el freno lo sujeta, en las fuertes se va); en un cambio de rasante
  rápido despega y aterriza con la suspensión. La carrocería se apoya en el terreno bajo las cuatro ruedas y unos
  muelles la hacen cabecear al frenar e inclinarse en las curvas.
- **Choques**: contra fachadas y pretiles el coche rebota un poco, desliza a lo largo de la pared y gira según
  dónde le dé el golpe; la cámara se sacude. Los pretiles de los puentes solo chocan a su altura. Contra el
  tráfico el impulso usa la velocidad relativa y el otro coche frena. El personaje a pie no atraviesa a los peatones.
- **Atropellos** (`src/knockdown.ts`): los peatones intentan apartarse del coche, pero tardan en
  reaccionar (entre 0,3 y 0,9 s; uno de cada cuatro va distraído y tarda casi 2 s) y se quitan a 2,6 m/s: de
  frente se atropella a unos ocho de cada diez y de refilón a unos tres. Si el coche llega hacia ellos a más de 3 m/s (≈ 11 km/h) salen despedidos como un
  cuerpo rígido: a ~0,8 veces la velocidad del coche, un poco hacia arriba y hacia el lado del golpe, dando vueltas
  (los pies hacia delante y la cabeza hacia el capó) con brazos y piernas abiertos y agitándose. Botan, se
  arrastran por el suelo (μ = 0,65), rebotan en fachadas y pretiles, quedan tendidos de 2,5 a 5 s y se levantan
  girando sobre los pies para volver a su acera. A 50 km/h acaban a unos 15–20 m. Por debajo de 11 km/h el coche
  solo los aparta. El golpe frena un poco el coche (el peatón pesa ~1/18 de lo que pesa él), lo hace cabecear y
  sacude la cámara. Un peatón que ya va volando o sigue encima del capó no cuenta como otro atropello: solo suma
  la velocidad relativa.

Límites conocidos: el tráfico sigue sus raíles (no sale despedido) y farolas, árboles y bancos no tienen colisión.
Las aceras se dibujan a ras de la calzada (el bordillo es una franja pintada): para levantarlas habría que recortar
cada acera con las calzadas que cruza, porque hoy en los cruces la acera de una calle pasa por debajo de la otra.

### Rendimiento

Pensado para que vaya fluido en un portátil normal con gráfica integrada:

- **Relieve troceado solo donde hace falta.** Calles, aceras, césped y agua se apoyan en el terreno partiendo los
  triángulos únicamente donde la cuesta cambia (más de 8 mm de desvío); el agua que sigue el río fuera del mapa no
  se construye. El río pasó de 3,4 millones de triángulos a unos 380.000.
- **Baldosas de 320 m.** La ciudad se construye en pocas mallas grandes y luego se parte en baldosas
  (`src/chunks.ts`), así la cámara y la caja de sombras del sol solo dibujan lo que tienen delante. Todas se suben a
  la GPU durante la pantalla de carga, para que no haya tirones al conducir o volar.
- **Sombras de 2048 px** (antes 4096 en equipos con más de 4 núcleos) y nada más allá de la niebla.
- **Peatones lejanos sin dibujar**: siguen andando, pero solo se dibujan los que están a menos de 230 m (320 m en la
  vista aérea).
- **Resolución adaptativa** (`src/quality.ts`): empieza como mucho a ×1,5 y baja sola (hasta el 55 %) si no llega a
  ~50 FPS; la recupera cuando sobra margen.

Para comprobarlo en cada equipo: añade `?fps` a la dirección (muestra FPS, resolución, llamadas de dibujo y
triángulos) y `?res=0.7` para fijar la resolución. `npm run build && npm run bench` mide con Playwright cuatro escenas
(a pie, corriendo, en coche, vista aérea) y cuenta llamadas de dibujo y vértices por frame; sin `--gpu` usa WebGL por
software, que sirve para comparar versiones en la misma máquina, no para saber los FPS reales de un portátil.

### Edificios

Las huellas y el número de plantas salen de las *partes de edificio* del Catastro (INSPIRE, municipio 37900).
La altura se estima como `plantas × 3,3 m + 1 m`. Los monumentos que en OpenStreetMap están modelados a mano
(catedrales, iglesias y torres con altura medida o con partes) se quedan de OSM, porque el Catastro solo da
plantas y no torres ni cúpulas. Las partes del Catastro heredan el nombre y el tipo del edificio de OSM que las
contiene. Si el Catastro no responde durante la compilación, la ciudad se genera igual con los edificios de OSM.

Aspecto (todo generado por código, sin ficheros de textura ni coste extra por frame):

- **Huellas simplificadas**: los quiebros de menos de 25 cm del Catastro se quitan. Antes partían la fachada en
  tramos tan cortos que salían ciegos, sin ventanas; además son menos triángulos.
- **Fachadas variadas**: cada textura de fachada son 2 vanos × 2 plantas con huecos distintos (contraventanas
  cerradas, cortinas, macetas, persianas a distintas alturas, aire acondicionado), desplazadas por edificio para
  que los vecinos no casen igual. Los huecos tienen hondura pintada (sombra del dintel y la jamba).
- **Casco histórico**: sillería de Villamayor o revoco pintado (crema, albero, almagre) con huecos tradicionales.
  La Plaza Mayor lleva soportales, balcones y antepecho con pináculos. Ensanche: revoco o ladrillo visto.
- **Suciedad y oclusión**: el color de cada muro se oscurece hacia la calle, horneado en el color de vértice.
- **Tejados**: teja árabe a cuatro aguas (~22°) sobre cualquier huella; si la huella es demasiado estrecha o
  quebrada, queda plano. Las azoteas del ensanche llevan antepecho y, en las grandes, el casetón de escalera.
- **Plantas bajas**: dos locales distintos por textura (toldos de colores, portal de vecinos de madera).

| Parte | Ficheros | Qué hace |
| --- | --- | --- |
| Datos | `scripts/` | Descarga OSM, el Catastro y el MDT del IGN de la zona y los convierte a JSON compacto en metros. Las descargas pasan por `scripts/http.mjs` (tiempo límite, reintentos, escritura atómica) |
| Arranque y bucle | `src/main.ts` | Crea las piezas, las conecta y decide el modo (a pie, coche, vista aérea) |
| Carga | `src/loader.ts` | Descarga los datos. Sin `city.json` no se juega; si falla el Catastro o el relieve, se sigue sin ellos |
| Escena | `src/scene.ts` | WebGL, cielo, sol y sombras |
| Cámara y controles | `src/followCamera.ts`, `src/input.ts` | Cámara en tercera persona; teclado, ratón y táctil |
| Base común | `src/geometry.ts`, `src/spatialGrid.ts`, `src/roads.ts`, `src/meshes.ts`, `src/dom.ts` | Geometría en planta, rejilla espacial, tipos de vía, unión de mallas, acceso al HTML y aviso de error |
| Relieve | `src/terrain.ts` | Altura del suelo y de los puentes en cualquier punto |
| Ciudad | `src/city.ts`, `src/textures.ts` | Calles, aceras, pasos de cebra, edificios, árboles y farolas (nunca sobre una calzada ni dentro de un edificio; las marcas viales se cortan en los cruces); texturas generadas por código |
| Red viaria | `src/network.ts` | Grafo de calles para coches y para peatones a partir de OSM |
| Vida | `src/agents.ts` | Tráfico y peatones instanciados (una llamada de dibujo por tipo) |
| Físicas | `src/physics.ts` | Colisionador de paredes y pretiles, paso fijo, muelles |
| Atropellos | `src/knockdown.ts` | Peatón atropellado como cuerpo rígido: lanzamiento, vueltas, botes, arrastre, tendido y levantarse |
| Jugador | `src/player.ts` | Personaje (con mochila), animación, gravedad y salto |
| Coche | `src/vehicle.ts`, `src/models.ts` | Inercia, adherencia y derrape, cuestas, saltos, suspensión y choques; la geometría es la misma que usa el tráfico |
| Bajar desde el mapa | `src/streetview.ts`, `src/spawn.ts` | Muñequito arrastrable, menú al pinchar y búsqueda del punto válido más cercano |
| Configuración | `src/config.ts`, `.env.example` | Ajustes del juego desde `.env`, validados y acotados |
| Rótulos | `src/labels.ts` | Nombres de calle, calle y barrio actuales |

Los módulos de base no importan nada del juego y el lint prohíbe los ciclos (`import/no-cycle`): antes de escribir
otra búsqueda espacial o cálculo de polígonos, mira `geometry.ts` y `spatialGrid.ts`.

### Si algo falla

- Sin WebGL, sin `city.json` o con un error inesperado en el bucle aparece un aviso con un botón para recargar, en
  lugar de una pantalla congelada.
- Si la tarjeta gráfica se reinicia, el juego se recupera solo; si a los 5 s no ha vuelto, sale el mismo aviso.

## Desarrollo en local

Requiere Node.js 22.

```bash
npm ci
npm run data      # descarga OSM, el Catastro y el relieve, y genera public/city/
npm run dev       # http://localhost:5173
npm run build     # comprobación de tipos y compilación a dist/
```

### Tests y comprobaciones

```bash
npm run check         # lint (oxlint) + tipos (tsc) + tests unitarios (Vitest)
npm run test:coverage # tests unitarios con informe de cobertura en coverage/
npm run data:check    # valida public/city/city.json (estructura, coordenadas, alturas, mínimos)
npm run data:fixture  # copia una ciudad sintética pequeña a public/city/ (sin descargar OSM)
npm run build && npm run test:e2e   # smoke test: abre la web en Chrome y comprueba que se dibuja sin errores
```

| Carpeta | Qué prueba |
| --- | --- |
| `tests/unit/web/` | Lógica del juego sin navegador: carga de datos, controles, geometría, grafo de calles, sentidos únicos, reparto de agentes, rasante y calzadas |
| `tests/unit/data/` | Pipeline de datos: proyección a metros, descargas y validador de `city.json` |
| `tests/unit/tools/` | Herramientas del CI: el `npm audit` con lista de excepciones |
| `tests/e2e/` | Smoke test de render, misiones y fallos de carga con Playwright y el Chrome del sistema (WebGL por software) |
| `tests/fixtures/` | Ciudad sintética para tests (se regenera con `node tests/fixtures/make-city.mjs tests/fixtures/city.json`) |

El lint usa [oxlint](https://oxc.rs/docs/guide/usage/linter) y no ESLint con typescript-eslint, porque este último
todavía no es compatible con TypeScript 7.

### Configuración (`.env`)

Copia `.env.example` a `.env` para cambiar en local el lugar de inicio, la velocidad máxima del coche, las
velocidades a pie, si se pueden coger coches del tráfico o los mensajes de depuración. `.env` y `.env.*` están en
`.gitignore`; solo se versiona el ejemplo. Los valores se validan al arrancar y, si alguno no es válido, se usa el de
por defecto.

**Ojo:** es una web estática. Todo lo que empieza por `VITE_` se mete en el JavaScript que descarga cualquier
visitante, así que en `.env` nunca van claves, tokens ni nada secreto: en el navegador no hay forma de ocultarlos.

## Ramas y publicación

- `main` es **producción**: cada cambio que llega a `main` se publica en GitHub Pages.
- `dev` es la rama de integración.
- Cada cambio se hace en una subrama de `dev` con el tipo delante: `dev-feat/NombreFuncionalidad` o
  `dev-fix/NombreError` (por ejemplo `dev-feat/CodeStructure`, `dev-fix/LintError`), y entra en `dev` por pull request.

## CI/CD

No hay servidor en producción: la web es estática y se sirve desde GitHub Pages. Por eso el CI se divide en
**front** (el juego que corre en el navegador) y **back** (el pipeline de datos, que es la única parte de servidor y
corre dentro de la Action).

El workflow `CI` (`.github/workflows/ci.yml`) corre en cada PR a `dev` o `main`, en cada push a `dev` y cada lunes, con
tres jobs en paralelo:

| Job | Qué hace |
| --- | --- |
| `back (lint, build, test)` | oxlint de `scripts/` y actionlint de los workflows; descarga OSM real (caché semanal), genera y valida `city.json`; tests del pipeline y smoke test de render con la ciudad real. Deja `city.json` como artefacto 7 días |
| `front (lint, typecheck, test, generate)` | oxlint y tipos; tests unitarios de `src/`; `vite build` y smoke test de render con la ciudad sintética |
| `npm audit (allowlist, blocking on new)` | Falla con cualquier vulnerabilidad moderada o peor que no esté aceptada en `.github/npm-audit-allowlist.json`; comprueba las firmas del registro |

Para aceptar una vulnerabilidad a conciencia (por ejemplo, una que solo afecta a herramientas de desarrollo y aún no
tiene arreglo), se añade a `.github/npm-audit-allowlist.json` con su `id` (GHSA), `package`, `reason` y `expires`. Al
caducar, el CI vuelve a fallar para revisarla; si deja de hacer falta, avisa para quitarla.

Además, `CodeQL` (`codeql.yml`) analiza la seguridad del código y de los workflows en cada PR, en cada push a `dev` o
`main` y cada lunes; los avisos salen en la pestaña *Security*.

El CD va aparte: `CD · Publicar en GitHub Pages` (`deploy.yml`) se lanza con cada push a `main`, a mano y cada lunes.
Repite la auditoría, los tests, la validación de datos reales, el build y el smoke test, y solo entonces publica. El
refresco semanal de OSM se lanza sobre `main`.

Los pasos comunes están en `.github/actions/` (`setup` y `city-data`) para no duplicarlos entre CI y CD.

## Privacidad

La web no recoge nada de quien la visita:

- Sin cookies, sin analíticas y sin publicidad. Los récords de las misiones se guardan solo en tu navegador
  (`localStorage`) y no salen de él.
- Sin peticiones a terceros: el código, los datos de la ciudad y la tipografía se sirven desde el propio sitio.
  Una política de seguridad de contenidos (CSP) impide cargar cualquier otra cosa.
- Los enlaces externos no envían la página de origen (`no-referrer`).

GitHub Pages, como cualquier alojamiento, registra datos técnicos de las visitas según su propia
[política de privacidad](https://docs.github.com/es/site-policy/privacy-policies/github-general-privacy-statement).

## Seguridad

- Web estática: no hay servidor, base de datos ni formularios.
- Dependencias mínimas (`three` y una tipografía), instaladas sin ejecutar scripts y auditadas en cada PR, cada
  lunes y antes de cada publicación; solo se aceptan excepciones con motivo y fecha de caducidad.
- Acciones de GitHub fijadas por SHA, con permisos mínimos por trabajo; solo el despliegue puede escribir en Pages.
- Dependabot avisa cada semana de actualizaciones de dependencias y acciones.

Si encuentras un problema de seguridad, abre un aviso privado desde la pestaña *Security* del repositorio en lugar
de una issue pública.

## Datos y licencias

- Datos de mapa © [colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright), licencia ODbL.
  El fichero generado `city.json` es una base de datos derivada y se distribuye también bajo ODbL.
- Edificios: elaboración propia a partir de datos de la
  [Dirección General del Catastro](https://www.catastro.hacienda.gob.es/webinspire/index.html), Ministerio de
  Hacienda. La fecha de consulta aparece en los créditos de la web. Se distribuye en un fichero aparte
  (`catastro.json`), transformado (huellas recortadas a la zona, en metros locales, y alturas estimadas por
  plantas), y no es cartografía catastral oficial. El fichero original descargado no se guarda ni se publica,
  como exigen las [condiciones de uso](https://www.catastro.hacienda.gob.es/pdf/ovc/licdescargaES.pdf).
- Relieve: MDT05 © [Instituto Geográfico Nacional](https://www.ign.es/web/politica-datos), licencia compatible con
  CC BY 4.0 (scne.es).
- Tipografía Big Shoulders Display, licencia SIL Open Font License.
- Modelos, texturas predeterminadas y personajes generados por código en este repositorio.
- Fachadas fotográficas: cada foto con su autor y licencia en `public/facades/manifest.json`,
  que la web muestra en los créditos.

## Fachadas fotográficas

Algunos muros llevan una foto real en lugar de la textura generada. Las fotos se colocan
**por posición**, no por edificio: una misma foto cubre las partes de un monumento que estén
en su línea y sigue valiendo aunque se regeneren los datos de OSM o del Catastro.

1. Elige una foto lo más frontal posible en **Wikimedia Commons** (monumentos) o
   **Mapillary** (calles). Nada de Google Maps ni Street View: sus condiciones lo prohíben.
   Mejor CC0 o CC BY; con CC BY-SA el atlas resultante también queda bajo CC BY-SA.
2. Añádela a `assets-src/facades/manifest.json`:

```json
{
  "name": "Fachada de las Escuelas Mayores (Universidad de Salamanca)",
  "file": "escuelas-mayores.jpg",
  "url": "https://upload.wikimedia.org/wikipedia/commons/d/d4/…fachada_01.jpg",
  "a": [-272.5, 391], "b": [-278.2, 402.5],
  "base": 2, "height": 15, "ppm": 48,
  "corners": [[56, 376], [1448, 419], [1496, 2040], [8, 2040]],
  "source": "Zarateman, Wikimedia Commons", "license": "CC0"
}
```

- `a` y `b`: extremos del muro, **izquierdo y derecho vistos desde la calle**, en metros
  locales `[x, z]` (x al este, z al sur, origen en la Plaza Mayor) o como `{"lat": …, "lon": …}`.
- `base` y `height`: metros sobre el suelo del borde inferior de la foto y altura que cubre.
  Lo que el edificio tenga por encima o por debajo sigue con la textura de piedra.
- `corners`: esquinas de la fachada en píxeles del original (tras la orientación EXIF),
  desde arriba a la izquierda en sentido horario. El script endereza la perspectiva.
- `ppm`: resolución en píxeles por metro (8-64, por defecto 24).
- `url`: solo `https://upload.wikimedia.org`. El original se descarga a
  `assets-src/facades/cache/`, que no se versiona. Una foto propia se deja en
  `assets-src/facades/<file>` y no necesita `url`.
- **`source` y `license` son obligatorios.** La web los muestra en los créditos.

3. Ejecuta `npm run data:facades`. Genera `public/facades/` (atlas `color.webp`, relieve
   `normal.webp` y `manifest.json`), que **sí se versiona**: la web publicada lo sirve tal
   cual, sin volver a descargar nada en el CI. El atlas mide como mucho 2048 × 2048.

El relieve es un mapa de normales sacado de la foto: hunde los huecos oscuros (ventanas y
puertas) y realza las franjas horizontales con contraste (cornisas). Solo cambia la
iluminación, no la geometría, y las sombras fuertes de la foto pueden engañarlo.

### Proyectar una toma sobre el Catastro

Guarda los originales autorizados en `assets-src/facades/cache/` con los nombres indicados
en la configuración. Los originales de los dos ejemplos son la [avenida de Portugal](https://panoramax.openstreetmap.fr/images/8f/7b/44/4a/452b-4605-a889-f5cfd1e3af57.jpg)
de panoramaps y la [Plaza Mayor en 360°](https://commons.wikimedia.org/wiki/File:Plaza_Mayor_de_Salamanca_360º_(8277686925).jpg)
de Rafa Medrano. Cada configuración identifica la fuente, la transformación y la licencia.

```sh
# Cuatro vistas, usa public/city/catastro.json y actualiza el atlas del juego
node --experimental-strip-types scripts/project-facades.mjs assets-src/facades/portugal.json
# 360° cilíndrico, requiere npm run data:catastro y solo escribe en cache/plaza360/
node --experimental-strip-types scripts/project-facades.mjs assets-src/facades/plaza360.json
```

Para un 360° esférico nivelado usa `model: "equirectangular"`. Indica la posición GPS,
el rumbo del centro en grados desde el norte, la altura de cámara (`eye`) y la cota
inferior de la foto (`base`) en metros. Las correcciones `adjustX` y `adjustZ` desplazan
el GPS al este y al sur. Ajusta la cámara una vez por toma. En el modelo cilíndrico
`cy` y `focal` se expresan como fracción de la altura. En el gran angular rectilíneo
(`pinhole`), la focal y `cx` se normalizan por el ancho y `cy` por la altura.

Empieza con `preview: true`. El proceso proyecta cada píxel del muro sobre la foto,
descarta tramos fuera de campo y comprueba oclusiones en tres puntos a media altura.
Revisa los bordes, balcones y obstáculos antes de integrar un lote. `groups` limita
la selección a los grupos del Catastro generado, que pueden cambiar al regenerarlo.
Con `rawParts: true` también se leen huellas sustituidas en el juego por modelos
manuales. Sin vista previa se sustituyen las entradas del mismo `id` y se hornea el atlas.

Para repetir la composición de Portugal, guarda las cuatro fotos de `sources` en la
caché como `portugal.jpg`, `hd132.jpg`, `hd130.jpg` y `hd145.jpg`. Para hornear de nuevo
los WebP ya rectificados basta con `npm run data:facades`.

En `layouts` se calibran manualmente los límites de cada planta. Cada fila de
`lines` contiene los píxeles `[xIzq, yIzq, xDer, yDer]` de un borde horizontal.
El proceso rectifica y combina las vistas en orden, de arriba abajo desde `start`
(en plantas). `span` y `band` delimitan la fracción horizontal y vertical que sustituye
una zona tapada. `feather` suaviza el borde en píxeles. Los tramos de `balconies`
indican inicio y fin relativos al ancho del edificio y vuelo estimado en metros.
El juego agrupa losas, montantes, barandillas y paneles en una malla instanciada.

### Avenida de Portugal

Además del primer tramo, las láminas `assets-src/facades/portugal-{oeste,este}.webp`
contienen 196 recortes para las plantas superiores. Los JSON del mismo nombre guardan
los muros, las esquinas en la lámina y los enlaces a las 142 fotos de panoramaps
(Panoramax, 28/01/2025). Las adaptaciones conservan la licencia
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
En `method`, `vista` indica una vista rectificada y `banda` una reconstrucción con
detalles repetidos del bloque para salvar obstáculos. Los balcones son estimaciones.
Los escaparates siguen siendo procedurales.

`npm run data:facades` regenera también los atlas de `public/facades/portugal-{oeste,este}/`
desde las láminas revisadas. Si sustituyes un recorte, actualiza `originals`, `source`,
`license` y `method`. Las seis huellas del aparcamiento que se muestran como rejillas
transitables se identifican en `src/portugal.ts`.
