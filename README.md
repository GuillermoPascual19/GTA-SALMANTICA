# Salmántica

Salamanca en 3D en el navegador: sus calles reales, gente paseando, tráfico y los monumentos de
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
- **Conducir:** tu coche aparece en la calzada más cercana, o súbete a cualquiera del
  tráfico o de los aparcados. Hay nueve modelos con las medidas de los que más se ven en España (utilitario, compacto,
  todocamino, furgoneta, taxi, un 600…), sin marcas reales.
- **Saber dónde estás**: la calle y el barrio, en una esquina de la pantalla.
- **Visitar los imprescindibles:** Plaza Mayor, Catedral, Huerto de Calixto y Melibea y Puente Romano.
- **Jugar misiones** (tecla `M`): una ruta por los imprescindibles, una búsqueda de detalles escondidos en la
  piedra, dos contrarreloj (a pie y en coche) y viajes de taxi. Ver [Misiones](#misiones).
- **Ganar dinero:** las misiones pagan según la medalla y hay 20 ranas doradas repartidas por los monumentos.
- **Meterte en líos:** robar coches, chocar con la policía o atropellar a alguien suma estrellas. La Policía Local te
  persigue; piérdela de vista, pinta el coche o acabarás detenido y con multa.
- **Cruzarte con la ciudad:** coches que van por su carril, paran en los semáforos y guardan la distancia, y peatones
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
| Mirar atrás en el coche | `C` | — |
| Claxon / arreglar y pintar el coche (100 €) | `H` / `R` | — |
| Sonido sí / no | `N` | — |
| Ir a un lugar | `1` Plaza Mayor · `2` Catedral · `3` Huerto · `4` Puente Romano | Botones de la esquina |
| Misiones | `M` abre el menú, `Esc` lo cierra | Botón «Misiones» |

También se puede jugar con **mando** (disposición estándar): palancas para moverse y mirar, gatillos para acelerar y frenar,
`A` o `RB` freno de mano y saltar, `B` correr, `Y` coche, `X` arreglar, `Atrás` vista aérea y pulsar las palancas para el
claxon y mirar atrás.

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
  más por las calles y un ritmo medio (5,2 m/s corriendo, 13 m/s en coche); la plata es un 35 % más y el bronce,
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
- los cortados se respetan (`scripts/terrain-cliffs.mjs`): donde el MDT tiene un escalón, la rejilla lleva una corrección
  cada 2 m, y cada 0,5 m en las celdas que cruza una muralla, que se calcula sin mezclar lo de arriba con lo de abajo. Así
  el Huerto de Calixto y Melibea es una terraza llana sobre la muralla y no una ladera hasta el río. La muralla arranca al
  pie y acaba en pretil sobre lo alto;
- los muros de contención de OSM con más de 2,5 m de desnivel hacen lo mismo en el casco y la ribera (hasta 850 m de la Plaza Mayor): la
  calle de arriba y la de abajo quedan a dos alturas, y las escaleras que los salvan son una rampa entre las dos. Si una calle dobla la
  punta del muro y quedaría un escalón en la calzada, ese trozo se deja como ladera;
- los puentes no siguen el cauce: su tablero va en recta entre las dos orillas;
- cada edificio arranca en el punto más bajo de su huella, así que nunca flota;
- jugador, coches (con su cabeceo en las cuestas), peatones, cámara y el marcador del mapa siguen el suelo;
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
- **Coche** (`src/vehicle.ts`): entre el simulador y la recreativa. Cada eje tiene su neumático, con una curva de agarre que
  sube hasta un pico y luego cae poco a poco, y el peso se reparte al frenar y acelerar. De ahí sale lo demás: pasado de
  velocidad se abre de morro, y el freno de mano suelta la trasera (un toque lo cruza 30–40°, mantenido acaba en trompo).
  Hace 0–100 km/h en unos 6,5 s y frena desde 100 en unos 35 m. Encima hay tres ayudas para el teclado: el tope del volante
  se ajusta a la velocidad, las ruedas contravolantean solas parte del derrape y el coche tiende a enderezarse. La gravedad
  tira en las cuestas reales, y en un cambio de rasante rápido despega y aterriza con la suspensión.
- **Agua** (`src/water.ts`): el Tormes y los estanques de más de 500 m² cubren. El coche frena de golpe, se cala con más de
  0,55 m de agua, flota con el morro caído, se llena y se hunde; a los 4 s aparece en el último sitio seco y llano de la
  orilla, de espaldas al río y con 35 puntos menos de estado. A pie se nada, despacio y sin saltar, y se sale andando. La corriente
  (0,5 m/s) sigue el sentido del río en OSM. La policía espera en la orilla. Por los puentes se pasa en seco. El fondo es inventado:
  el LiDAR mide la lámina y no lo que hay debajo, así que baja 0,45 m por metro desde la orilla hasta 3,4 m (0,9 m en
  estanques y brazos pequeños). Un brazo de pocos metros aún se puede cruzar si se entra lanzado.
- **Cámara** (`src/followCamera.ts`): avanza con el coche (sin tirones aunque varíen los FPS), se abre un poco con la velocidad y, si se gira a
  mano, espera un segundo antes de volver.
- **Choques** (`src/shove.ts`): el tráfico, los aparcados y la policía tienen masa: salen despedidos, giran y chocan entre sí.
  Un coche del tráfico golpeado vuelve a su carril si puede y, si queda cruzado, se queda siniestrado hasta que te alejas.
  De refilón contra una fachada el morro se endereza en vez de engancharse. Las farolas se tumban y los árboles aguantan
  (`src/props.ts`). Los pretiles de los puentes solo chocan a su altura.
- **Ancho de las calles** (`scripts/widths.mjs`): si OSM no lo trae, la calzada se ajusta al hueco medido entre fachadas para dejar
  1,5 m de acera por lado, sin bajar de lo que necesita un coche (3,4 m en sentido único, 5 m en doble, más el aparcamiento).
- **Palomas** (`src/pigeons.ts`): bandadas en plazas y parques; se apartan de quien pasea y echan a volar si alguien llega deprisa.
- **Efectos** (`src/fx.ts`): marcas de goma, humo de neumático y chispas.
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

**Por dónde no se pasa.** Los muros de contención y las tapias de OSM (`barrier=retaining_wall` y `wall`) se levantan y chocan
(`scripts/barriers.mjs`, `src/build/barriers.ts`). OSM los dibuja enteros, así que se cortan donde los cruza una calle, un camino, una
escalera o una puerta: para abrir o cerrar un paso basta con corregirlo en OSM. Las escaleras sin rampa tienen peldaños y frenan a los
coches, no a quien va a pie (`src/build/stairs.ts`). Las vallas (`fence`) aún no se dibujan ni chocan.

Límites conocidos: los semáforos, las señales y los bancos no tienen colisión, y la policía no choca con los árboles.
Las aceras se dibujan a ras de la calzada (el bordillo es una franja pintada): para levantarlas habría que recortar
cada acera con las calzadas que cruza, porque hoy en los cruces la acera de una calle pasa por debajo de la otra.

### Calles, tráfico y partida

- **Marcas viales** (`src/markings.ts`, `src/lanes.ts`): el número de carriles, los sentidos, las flechas y el
  aparcamiento salen de OSM (`lanes`, `turn:lanes`, `parking:*`). La línea se vuelve continua antes de cada detención y los
  pasos de cebra están donde los marca OSM. El tráfico usa el mismo reparto, así que va por donde está pintado.
- **Semáforos** (`src/signals.ts`): los de OSM, agrupados por cruce en dos fases que nunca coinciden en verde. Los tiempos
  son inventados: OSM no los tiene.
- **Tráfico** (`src/agents.ts`): cada coche elige su camino con 40 m de antelación y frena por curvas, semáforos, cedas,
  resaltos, coches y personas. Antes de entrar en un cruce lo reserva: pasa si nadie que lo tenga se cruza con él y si cabe
  al otro lado, así nadie se queda parado en medio. Rodea lo que no se va a mover (tu coche en doble fila, uno
  siniestrado) si hay sitio, y alrededor del jugador solo circulan los que caben (uno cada 100 m de carril).
  Ninguno avanza si con eso se mete en otro (`overlap`, con el rectángulo entero del coche): si dos se quedan enfrentados,
  uno da marcha atrás y cede. En las calles de doble sentido con un solo carril cada uno se arrima a su derecha.
  En las glorietas de OSM manda quien circula y nadie entra si están llenas.
- **Peatones** (`buildPaths` en `src/network.ts`): andan por una red propia de aceras, calles peatonales y pasos de cebra, que
  solo pisa la calzada en los pasos. Esperan a que los coches tengan rojo; en los pasos sin semáforo cruzan en grupo y
  luego dejan pasar.
- **Semáforos en onda verde** (`greenWave` en `src/signals.ts`): cada regulador va desfasado para que quien sale de uno pille abierto
  el siguiente. Las plazas por las que se circula en redondo (la plaza de España) funcionan como glorietas aunque OSM no lo diga.
- **Resaltos** (`src/humps.ts`): los `traffic_calming` de OSM (pasos sobreelevados, lomos, badenes y bandas), con las medidas de la
  Orden FOM/3053/2008. Se notan al volante. OSM solo tiene 14 en la zona: para añadir más, hay que marcarlos allí.
- **Personas** (`src/human.ts`): el cuerpo se describe con volúmenes suaves y se convierte en malla al cargar, sin descargar
  modelos. El jugador (1,76 m) lleva esqueleto; los peatones, dos niveles de detalle animados en el shader.
- **Policía** (`src/police.ts`): conduce con la misma física que el jugador y busca ruta por las calles.
- El dinero y las ranas se guardan en este navegador (`localStorage`), como los récords.

### Rendimiento

Pensado para que vaya fluido en un portátil normal con gráfica integrada:

- **Relieve troceado solo donde hace falta.** Calles, aceras, césped y agua se apoyan en el terreno partiendo los
  triángulos únicamente donde la cuesta cambia (más de 8 mm de desvío); el agua que sigue el río fuera del mapa no
  se construye. El río pasó de 3,4 millones de triángulos a unos 380.000.
- **Baldosas de 220 m (400 m en el suelo).** La ciudad se construye en pocas mallas grandes y luego se parte en baldosas
  (`src/chunks.ts`), así la cámara y la caja de sombras del sol solo dibujan lo que tienen delante. Lo que se ve
  al empezar se sube a la GPU durante la pantalla de carga; el resto, unos 4 MB por fotograma ya jugando y de cerca a lejos.
- **La ciudad la construyen otros hilos, por zonas** (`src/cityStream.ts`, `src/city.worker.ts`, `src/build/zones.ts`). Entre dos
  y cuatro hilos levantan primero el suelo y los edificios de alrededor, y con eso ya se juega; las demás zonas llegan después,
  empezando por la más cercana a donde se esté, y la niebla tapa lo que falta. Cada zona aparece entera cuando está subida a
  la GPU. Si el navegador no puede usar hilos, se construye todo en el principal, como antes.
- **Carga en paralelo.** Los datos se piden todos a la vez y el controlador de la gráfica compila los programas
  (`src/precompile.ts`) mientras tanto. Un material nuevo se añade también a `precompile.ts`: con `VITE_DEBUG` la consola
  dice cuántos programas se han compilado tarde.
- **Edificios lejanos** (`src/cityLod.ts`). El relieve menudo (alféizares, impostas, cantos de balcón) solo se dibuja a
  menos de 160 m, y de cada baldosa se saltan los muros que dan la espalda a la cámara. Lo segundo no cambia ni un píxel.
- **Lo que tapan los edificios no se dibuja** (`src/sight.ts`). En cada fotograma se calcula el horizonte que forman las
  manzanas cercanas; las baldosas, los coches y la gente que quedan enteros por debajo, o fuera de la pantalla, se saltan.
  Con la ciudad real, la Plaza Mayor pasó de 14,9 a 4,0 millones de vértices por fotograma sumando las sombras, y en 12
  vistas a pie la imagen cambia como mucho en 14 píxeles de 518.400.
- **La sombra de los edificios va en mallas aparte**, sin los muros que miran al sol: three.js solo usa los otros.
- **Vértices compartidos**: cada baldosa lleva índice y la GPU no calcula dos veces las esquinas de un cuadrado.
- **Sombras de 2048 px** (antes 4096 en equipos con más de 4 núcleos) y nada más allá de la niebla.
- **Peatones lejanos sin dibujar**: siguen andando, pero solo se dibujan los que están a menos de 160 m (320 m en la
  vista aérea); a partir de 28 m, con una malla más sencilla, y a partir de 60 m con otra mínima. Los que quedan lejos reaparecen en calles cercanas.
- **Versiones sencillas a lo lejos**: los árboles a más de 95 m (`src/treeLod.ts`) y el tráfico a más de 60 m. Con la ciudad de
  OSM, un fotograma en coche pasa de 21,7 a 15,3 millones de vértices.
- **Geometría compacta** (`Grow` en `src/build/builder.ts`): normales en 8 bits y colores en 16. Construir la ciudad pasó
  de 1,8 GB de memoria a 0,7 GB.
- **Lo pequeño, solo de cerca**: ventanas, rejas, rótulos y farolas tienen cada uno su distancia (`SMALL` en `src/cityLod.ts`).
- **Cinco niveles de calidad** (`src/quality.ts`): móvil, baja, media, alta y cine, en el menú «Gráficos» o con `?calidad=`. En
  automático, móvil en pantallas táctiles, baja con hasta cuatro hilos y media en los demás. En los dos primeros, lo lejano que
  lleva un rato sin verse suelta la memoria de la gráfica.
- **Calidad adaptativa**: si no llega a ~50 FPS, primero rehace las sombras un fotograma sí y otro no y acerca el relieve y la
  niebla; después baja la resolución (hasta el 55 %), y si aun así no llega, recorta algo más. Lo recupera cuando sobra margen.

Para comprobarlo en cada equipo: añade `?fps` a la dirección (muestra FPS, resolución, llamadas de dibujo,
triángulos y cuánto tardó cada fase de la carga) y `?res=0.7` para fijar la resolución (`?recorte=1` o `2` fija los demás recortes). `npm run build && npm run bench` mide con Playwright cuatro escenas
(a pie, corriendo, en coche, vista aérea) y cuenta llamadas de dibujo y vértices por frame; sin `--gpu` usa WebGL por
software, que sirve para comparar versiones en la misma máquina, no para saber los FPS reales de un portátil.

### Edificios

Las huellas y el número de plantas salen de las *partes de edificio* del Catastro (INSPIRE, municipio 37900). Los
monumentos que en OpenStreetMap están modelados a mano (las Catedrales, la Clerecía, la Torre del Clavero...) se quedan
de OSM con sus cubiertas, colores y materiales (`roof:shape`, `roof:height`, `building:colour`...). Las partes del
Catastro heredan el nombre y el tipo del edificio de OSM que las contiene. Si el Catastro no responde durante la
compilación, la ciudad se genera igual con los edificios de OSM.

**Alturas medidas.** El Catastro cuenta la nave de una iglesia como una planta, así que La Purísima salía de 4 m. Ahora
la altura se mide con el LiDAR del IGN (superficie menos terreno, `scripts/building-heights.mjs`): en los edificios
singulares manda el LiDAR; en el resto corrige como mucho 6 m la estimación por plantas (`plantas × 3,3 m + 1 m`). La
rejilla es de 5 m: sirve para volúmenes, no para una torre estrecha.

**Fichas de fachada.** Cada edificio corriente tiene una línea en `data/fichas.json` que dice lo que se ve en su
fachada: `muro vanos bajo [extras]`. Por ejemplo, `o 3b/3v^6a cpc:p #m` es un revoco ocre con tres balcones en la
primera, tres ventanas en las siguientes, un ático de seis arcos y un bajo de arenisca con comercio, portal y comercio,
todo con carpintería de madera. Las letras están en `src/build/ficha.ts` y `src/build/facade.ts` las convierte en
huecos, balcones, miradores y soportales. Lo que nadie ha mirado aún toma la ficha de un edificio revisado parecido (época,
plantas, ancho y barrio; `estimate` en `scripts/fichas-orden.mjs`). Hace falta `npm run data` antes de usar estas herramientas:

`data/fichas-fotos.json` guarda fichas por posición, descritas mirando fotos de Panoramax (la avenida de Portugal). Un bajo `=`
conserva el estimado, porque esas fotos no lo enseñan. Una ficha de `data/fichas.json` manda sobre ellas.

| Orden | Para qué |
| --- | --- |
| `npm run fichas` | Taller en el navegador: foto del Catastro, edificio en 3D que se rehace al escribir, enlace a Street View y guardado |
| `npm run fichas:lamina -- 0 40 --reparto` | Lámina con 40 fotos numeradas en `test-results/fichas/lamina.jpg`. Con `--calle nombre`, una calle; con `--dudosas`, las que no tienen foto útil |
| `npm run fichas:apuntar` | Guarda por lotes: lee `número ficha` por línea (`=3` copia la 3, `?` = no se ve) |
| `npm run fichas:comparar -- 0 12 --calle Toro` | Foto y resultado juntos en `test-results/fichas/comparar.jpg` |

**Negocios.** Los comercios, bares y demás locales con nombre salen de OpenStreetMap (`npm run data:locales`). Cada uno se
coloca en la fachada que le toca, con un escaparate de su clase y su rótulo. Mientras nadie lo revise, los colores y la
letra son inventados (o los de la cadena, en `scripts/locales-marcas.mjs`). Lo que se ve de verdad en Street View se
apunta en `data/locales.json`, calle a calle:

| Orden | Qué hace |
|---|---|
| `npm run locales -- Toro` | Numera los locales de la calle, con un enlace a Street View que mira a cada uno. `--pendientes`: solo los que faltan |
| `npm run locales:apuntar` | Guarda por lotes: `3 Texto \| #111 #fff n^ m#222 t#a33 b \| bar`; `7 x`, cerrado; `+120.5,-88 Texto \| … \| …`, uno que no está en OSM |
| `npm run locales -- Toro --fotos` | Cómo quedan en el juego, en hojas de 24: `test-results/locales/lamina-1.jpg`, `-2`… |
| `npm run locales -- --resumen` | Cuántos hay revisados en cada calle |

El rótulo es `fondo tinta letra [extras]` (`src/build/rotulo.ts`): fondo `-` para letras sueltas sobre el muro; letra
`p`, `n`, `c`, `s` o `m`, con `^` en mayúsculas; `m#…` carpintería, `t#…` toldo, `b` banderola. Ojo con la fecha de la
foto: Google mezcla tomas de 2009 con recientes. No se copian logotipos.

Después de apuntar fichas, `npm run data:build` las lleva al juego. Las fotos solo se miran para describir la fachada: no se
guardan en el repositorio, no se calcan y no se usan como textura. Las medidas salen del Catastro.

**Kit de piezas** (`src/build/`). Los edificios reconocibles se montan con las mismas piezas, dibujadas sobre un «marco
de fachada» (`Frame`: u a lo largo, v hacia arriba, d hacia la calle):

| Fichero | Qué tiene |
| --- | --- |
| `frame.ts` | Primitivas: paño, caja, arcos (medio punto, ojival, rebajado), muro calado, frontón, cuerpo de revolución |
| `kit.ts` | Ventana, balcón, portada, columna, pináculo, balaustrada, crestería, galería, tapiz plateresco, espadaña, reloj, pórtico, vieira |
| `roofs.ts` | Cubiertas de OSM (dos y cuatro aguas, pirámide, cúpula, bóveda...) sobre cualquier huella |
| `looks.ts` | Edificios corrientes: material, color y terrazas según su año y uso en el Catastro |
| `styles.ts` | Viste los muros por familia: iglesia, gótico, palacio, convento, civil, mercado |
| `landmarks.ts` | Recetas: qué piezas lleva cada monumento y en qué fachada. También puentes y estatuas |
| `plazaMayor.ts` | Plaza Mayor: 88 arcos, Ayuntamiento y Pabellón Real; se puede pasear por los soportales |
| `site.ts` | Qué paños se ven, qué tapa cada vecino y qué fachada da a la calle |
| `signs.ts` | Rótulos y placas con el nombre, en una sola textura |

Para añadir un monumento basta una entrada en `LANDMARKS`. `npm run shots -- conchas` hace fotos con el visor de
desarrollo (`tools/visor.html`) desde los encuadres de `scripts/shots.config.mjs`; con `CHROME_PATH` se elige el navegador,
`GL=gl-egl` usa la gráfica del equipo, `--cerca` construye solo los alrededores (menos memoria) y `--vida` añade tráfico y
gente. El filtro es texto: admite `^` (empieza por), `$` (acaba en) y `|` (varias opciones), como `'conchas|^foto-'`.
`tools/modelos.html` es el escaparate de vehículos y personas.

`npm run audit` revisa toda la ciudad y lista las piezas que invaden la calle, las que se atraviesan y las que flotan
(`tools/audit.ts`). Conviene pasarlo tras tocar una receta. La colisión de portadas, columnas y estatuas se saca de su
propia geometría, así que coincide con lo que se ve.

Las recetas son una interpretación: huellas y alturas salen de los datos, y la composición de parte de las fachadas
(Universidad, Anaya, Casa Lis, Monterrey, el Mercado, el Pabellón Real) se ha contrastado con fotografías, pero no hay
levantamiento de planos. Los edificios sin nombre tienen huella, altura, época y uso reales; su fachada concreta es
genérica, con proporciones de materiales sacadas de una muestra de fotos.

Aspecto (todo generado por código, sin ficheros de textura ni coste extra por frame):

- **Huellas simplificadas**: los quiebros de menos de 25 cm del Catastro se quitan. Antes partían la fachada en
  tramos tan cortos que salían ciegos, sin ventanas; además son menos triángulos.
- **Fachadas variadas**: cada textura de fachada son 2 vanos × 2 plantas con huecos distintos (contraventanas
  cerradas, cortinas, macetas, persianas a distintas alturas, aire acondicionado), desplazadas por edificio para
  que los vecinos no casen igual. Los huecos tienen hondura pintada (sombra del dintel y la jamba).
- **Casco histórico**: sillería de Villamayor o revoco pintado (crema, albero, almagre) con huecos tradicionales.
  Ensanche: revoco o ladrillo visto.
- **Suciedad y oclusión**: el color de cada muro se oscurece hacia la calle, horneado en el color de vértice.
- **Medianeras**: los muros que tapa el edificio vecino no se construyen.
- **Pavimento real**: losa, adoquín, asfalto o tierra según la etiqueta `surface` de OSM (la trae el 94 % de las vías).
  En el casco la losa va de fachada a fachada. Los recuadros, farolas y terrazas de la Plaza Mayor siguen la ortofoto
  del PNOA (IGN), que solo se ha mirado como referencia. El damero de la Plaza Mayor, los paños de Anaya y la forma de
  las farolas se han dibujado a mano tras mirar qué material hay; no se usa ninguna imagen ajena como textura.
- **Suelo**: entre las fachadas y la calle hay pavimento, no césped. Los árboles, estatuas, fuentes y restos de muralla
  están donde los sitúa OSM.
- **Tejados**: teja árabe a cuatro aguas (~22°) sobre cualquier huella; si la huella es demasiado estrecha o
  quebrada, queda plano. Las azoteas del ensanche llevan antepecho y, en las grandes, el casetón de escalera.
- **Plantas bajas**: dos locales distintos por textura (toldos de colores, portal de vecinos de madera).

| Parte | Ficheros | Qué hace |
| --- | --- | --- |
| Datos | `scripts/` | Descarga OSM, el Catastro y el MDT del IGN de la zona y los convierte a JSON compacto en metros. Las descargas pasan por `scripts/http.mjs` (tiempo límite, reintentos, escritura atómica) |
| Arranque y bucle | `src/main.ts` | Crea las piezas, las conecta y decide el modo (a pie, coche, vista aérea) |
| Carga | `src/loader.ts`, `src/precompile.ts`, `src/cityStream.ts`, `src/city.worker.ts`, `src/wire.ts`, `src/tiling.ts` | Descarga los datos, adelanta los programas de la GPU y reparte la construcción de la ciudad entre varios hilos. Sin `city.json` no se juega; si falla el Catastro o el relieve, se sigue sin ellos |
| Escena | `src/scene.ts`, `src/light.ts`, `src/skylight.ts` | WebGL, cielo, sol y sombras; cielo que ve cada calle, reflejos en los cristales y niebla |
| Cámara y controles | `src/followCamera.ts`, `src/input.ts` | Cámara en tercera persona; teclado, ratón y táctil |
| Base común | `src/geometry.ts`, `src/spatialGrid.ts`, `src/roads.ts`, `src/meshes.ts`, `src/dom.ts` | Geometría en planta, rejilla espacial, tipos de vía, unión de mallas, acceso al HTML y aviso de error |
| Relieve | `src/terrain.ts` | Altura del suelo y de los puentes en cualquier punto |
| Ciudad | `src/city.ts`, `src/build/`, `src/textures.ts` | Calles, aceras, pasos de cebra, edificios, árboles y farolas (nunca sobre una calzada ni dentro de un edificio; las marcas viales se cortan en los cruces); texturas generadas por código |
| Red viaria | `src/network.ts` | Grafo de calles para coches y para peatones a partir de OSM |
| Vida | `src/agents.ts`, `src/people.ts`, `src/parked.ts`, `src/human.ts` | Tráfico, peatones y aparcados instanciados; cuerpo de las personas |
| Calles | `src/lanes.ts`, `src/markings.ts`, `src/signals.ts`, `src/roadSigns.ts` | Carriles, marcas viales, semáforos y señales |
| Partida | `src/game.ts`, `src/police.ts`, `src/frogs.ts`, `src/pigeons.ts`, `src/minimap.ts`, `src/sound.ts`, `src/fx.ts` | Dinero, estrellas, policía, ranas, minimapa, sonido y humo |
| Físicas | `src/physics.ts` | Colisionador de paredes y pretiles, paso fijo, muelles |
| Atropellos | `src/knockdown.ts` | Peatón atropellado como cuerpo rígido: lanzamiento, vueltas, botes, arrastre, tendido y levantarse |
| Jugador | `src/player.ts` | Personaje (con mochila), animación, gravedad y salto |
| Coche | `src/vehicle.ts`, `src/models.ts` | Nueve modelos, daños, inercia, adherencia y derrape, cuestas, saltos, suspensión y choques; la geometría es la misma que usa el tráfico |
| Bajar desde el mapa | `src/streetview.ts`, `src/spawn.ts` | Muñequito arrastrable, menú al pinchar y búsqueda del punto válido más cercano |
| Configuración | `src/config.ts`, `.env.example` | Ajustes del juego desde `.env`, validados y acotados |
| Dónde estás | `src/labels.ts` | Calle y barrio actuales |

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

- Sin cookies, sin analíticas y sin publicidad. Los récords, el dinero y las ranas se guardan solo en tu
  navegador (`localStorage`) y no salen de él.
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

### Cuándo usar foto y cuándo ficha

La ficha es la base de toda la ciudad. La foto solo se queda si es casi frontal, nítida (20 px/m o más si se ve de cerca) y
sin árboles ni coches delante: portadas y edificios singulares. Donde hay foto, la ficha no dibuja huecos, balcones ni rótulos
(`src/build/photos.ts`). Una receta de `src/build/landmarks.ts` puede poner el volumen y dejar la cara a la foto, como en la
fachada de la Universidad. Para comparar: `node scripts/shots.mjs '^foto-' --cerca`, con y sin `--sinfotos`.

De la avenida de Portugal se retiraron 392 recortes a 10 px/m, borrosos de cerca, y sus edificios pasaron a fichas
descritas a partir de esas mismas fotos. Las seis huellas del aparcamiento que se muestran como rejillas transitables se
identifican en `public/overrides/vents.json`. Los cuatro recortes que quedan (`assets-src/facades/portugal-este.json`) son de
panoramaps (Panoramax, 28/01/2025) y conservan la licencia [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
