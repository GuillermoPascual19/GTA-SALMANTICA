# Fachadas fotográficas · tanda 1

## Calle de San Francisco Javier

La [consulta de Panoramax](https://api.panoramax.xyz/api/search?bbox=-5.65742,40.96458,-5.65644,40.96680&limit=500) devolvió 64 fotos. Se usaron 7 de panoramaps del 28/01/2025. Los originales y sus adaptaciones se atribuyen bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

| Original en caché y enlace | Cámaras que lo usan |
| --- | --- |
| [sfj3.jpg](https://panoramax.openstreetmap.fr/images/1d/3d/32/f8/29b5-4734-b7f7-11948e952a0b.jpg) | 8 |
| [sfj7.jpg](https://panoramax.openstreetmap.fr/images/d5/31/5e/61/3fa1-46f0-9b0f-3d56934be447.jpg) | 2 |
| [sfj10.jpg](https://panoramax.openstreetmap.fr/images/43/73/6e/9d/d75b-4cc7-a161-8e6575d3b6b9.jpg) | 4, 6 |
| [sfj11.jpg](https://panoramax.openstreetmap.fr/images/4d/f4/c9/20/ff65-4965-8e85-1c5e852d2e6b.jpg) | 3 |
| [sfj12.jpg](https://panoramax.openstreetmap.fr/images/52/cd/c1/51/2a3e-45f3-b7b7-69a7190e77a6.jpg) | 6, 7 |
| [sfj21.jpg](https://panoramax.openstreetmap.fr/images/96/e0/c0/d2/ac74-46bd-a661-e3f55cd1b657.jpg) | 5 |
| [sfj26.jpg](https://panoramax.openstreetmap.fr/images/27/0b/2b/17/9c38-40ae-b7e4-bff8e6e9e282.jpg) | 1 |

Se hornearon **5 tramos de muro** de los grupos catastrales 103075 y 103076. Hay 8 bandas en total, 5 de pisos a 16 px/m y 3 de bajos a 25 px/m. La cámara 6 combina dos perspectivas de los locales. Se calibraron los recortes a mano y se generaron las normales a partir del color. Las barandillas de la cámara 3 tienen vuelo estimado.

La lámina mide **1609 × 344 px**. El color ocupa 99 758 bytes y las normales 23 240 bytes. En conjunto suman **0,123 MB** (122 998 bytes).

Se descartaron 57 tomas. Al sur predominan los árboles, los setos y los vehículos delante de los portales. En el extremo norte los planos más próximos cortan las plantas altas, y coches y contenedores tapan los bajos. En el bloque elegido se excluyeron los encuadres redundantes, con señales o con excesiva fuga lateral. Se conservaron los materiales del juego donde faltaba cobertura limpia. Los recortes excluyen caras y matrículas.

Para reproducir el horneado desde los recortes, ejecuta `npm run data:facades`. Para repetir la proyección, guarda los originales en `assets-src/facades/cache/` con los nombres de la tabla y ejecuta `node --experimental-strip-types scripts/project-facades.mjs assets-src/facades/san-francisco-javier-camara-1.json` para cada cámara del 1 al 8, en orden. Después regenera las láminas.

## Calle Libreros (sustituida)

Ahora la fachada de las Escuelas Mayores está en `universidad.json`: tapiz de la foto de Zarateman (CC0), con las columnas a plomo y la luz igualada, y puertas y arcos de la de manelzaera (CC BY-SA 4.0). Va sobre el volumen de la receta de `src/build/landmarks.ts`. Lo que sigue describe la versión anterior.

Escuelas Mayores, grupo 101170. Tres fotografías casi frontales de Commons para tres muros del mismo edificio. La portada ajustada al Catastro tiene 54 px/m, el cuerpo posterior 28 y el zócalo 25. Se aumentó la densidad para conservar el detalle de la talla. Los recortes se rectificaron a doble resolución antes de reducirlos, con corrección de tono en la piedra posterior. La cornisa del juego sigue separando los planos. El atlas principal queda intacto. Se descartaron procesiones, vistas oblicuas de la calle, puertas y escudos aislados del colegio y de la Casa-Museo, y vistas con peatones ante la portada. Parte de las miniaturas de la Universidad no estaba disponible por límite de peticiones.

- [libreros-portada.webp](https://commons.wikimedia.org/wiki/File:Salamanca%2C_Universitat_-_54619507647.jpg) · manelzaera · Wikimedia Commons, 28-06-2025 (rectificación y normales) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
- [libreros-escuelas.webp](https://commons.wikimedia.org/wiki/File:Salamanca_%282%29.jpg) · Francisco Santiago · Wikimedia Commons, 23-08-2015 (rectificación y normales) · CC BY-SA 2.0 https://creativecommons.org/licenses/by-sa/2.0/
- [libreros-lateral.webp](https://commons.wikimedia.org/wiki/File:Salamanca_-_Universidad_%282%29.jpg) · Josep Maria Viñolas Esteva · Wikimedia Commons, 28-07-2026 (rectificación y normales) · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/

Atlas de 1597 × 605 px. Color y normales suman 421892 bytes (0,422 MB). 369302 bytes corresponden al color y 52590 a las normales.

## Calle Compañía

Dos fotografías de Wikimedia Commons para dos frentes. Se rectificaron el acceso de la Universidad Pontificia (101185, 64 px/m) y el chaflán de piedra (101447, 32 px/m). Se ajustó la perspectiva a las aristas de cada tramo y se evitó incluir a las personas de la calle. Se descartaron procesiones, detalles aislados, fachadas sin correspondencia en el Catastro del juego y balcones cortados por otros edificios. Las vistas de la Casa de las Conchas y San Benito no se aplicaron a los modelos de OSM. No se extendió la textura del chaflán a las paredes laterales.

- [compania-pontificia.webp](https://commons.wikimedia.org/wiki/File:Salamanca%2C_Universidad_Pontificia.jpg) · manelzaera · Wikimedia Commons, 25-06-2025 (rectificación y normales) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
- [compania-chaflan.webp](https://commons.wikimedia.org/wiki/File:Spain-Salamanca-P1240964_%2825798571751%29.jpg) · mmmmngai@rogers.com · Wikimedia Commons, 05-03-2016 (rectificación y normales) · CC BY-SA 2.0 https://creativecommons.org/licenses/by-sa/2.0/

Atlas de 585 × 502 px. Color y normales suman 92470 bytes (0,092 MB). 79072 bytes corresponden al color y 13398 a las normales.

## San Esteban y Casa de las Conchas

Tres fotografías de Flickr y una de Zenodo, con el autor y la licencia comprobados en la página de cada una.

- [san-esteban-retablo.webp](https://www.flickr.com/photos/75710752@N04/8243616011) · Santiago Abella · Flickr (rectificación, retoque y normales) · Public Domain Mark 1.0, puesta por su autor https://creativecommons.org/publicdomain/mark/1.0/
- [conchas-compania.webp](https://www.flickr.com/photos/respenda/5342591087) · Miguel A. García · Flickr (composición, rectificación y normales) · CC BY 2.0 https://creativecommons.org/licenses/by/2.0/
- [conchas-compania.webp](https://www.flickr.com/photos/154650255@N03/54008471553) · Herbert Frank · Flickr (ventana gótica y reja; composición, rectificación y normales) · CC BY 2.0 https://creativecommons.org/licenses/by/2.0/
- [conchas-rua-esquina.webp](https://zenodo.org/records/14069266) · Paul M. R. Maeyaert · Zenodo (rectificación, composición y normales; la puerta, de la [toma 016913](https://zenodo.org/records/14069270)) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/

**San Esteban.** Se rectificó solo el plano del retablo; la proporción sale del arco de medio punto de la puerta. La franja derecha estaba en sombra y se rehízo con la izquierda en espejo, y la base que tapaban cuatro personas, con el zócalo vecino. El arco, los machones, el frontón y la espadaña son volumen de la receta de `src/build/landmarks.ts`.

**Casa de las Conchas.** El muro de la calle Compañía es una composición, no una foto entera: la portada y sus dos ventanas y la ventana con reja de la esquina van en su sitio aproximado; el resto repite sillares y conchas, y las demás rejas están repetidas sin comprobar. La puerta es del juego, porque la foto la corta. El paño de la esquina a la Rúa es una foto casi frontal rectificada; arriba, abajo y a la derecha del encuadre se repiten sus hiladas, y la ventana alta y la puerta van en sitio aproximado. El ala que sigue por la Rúa no lleva conchas y es modelada.

## Clerecía

La portada, las torres y la linterna son modelo, sin foto encima: las tomas libres son oblicuas y dan unos 20 px por metro, menos que la piedra del juego. Los motivos (columnas, cartelas, canecillos, puertas, peineta) siguen las fotos [016912](https://zenodo.org/records/14069264), [016913](https://zenodo.org/records/14069270) y [016914](https://zenodo.org/records/14069268) de Paul M. R. Maeyaert (CC BY-SA 4.0). La posición de las columnas y las cotas de las cornisas son de OpenStreetMap. Medidas de puertas, ventana y cartelas estimadas a ojo.

## Catedral

**Portada oeste.** Una sola fotografía, [catedral-oeste.webp](https://zenodo.org/records/14069290) · Paul M. R. Maeyaert · Zenodo (toma 016875; rectificación, igualado de luz y color, recorte por planos y normales) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/

La foto se separó en dos planos con la perspectiva resuelta para cada uno: el de las puertas, unos 3,5 m al fondo, y el de los arcos y machones. El original estaba medio en sombra al atardecer; se igualó, y quedan costuras tenues en la calle de la derecha. La escala sale de los 16,4 m entre machones de OpenStreetMap. El centro mantiene su proporción; las calles laterales se estrechan un poco para caber en los huecos del mapa. El intradós de los arcos es liso (la bóveda de crucería no se modela), y el machón de la esquina norte, la cornisa y el hastial son modelo.

**Torre y cimborrio.** Modelo, sin foto encima. Siguen las tomas [016873](https://zenodo.org/records/14069296), [016870](https://zenodo.org/records/14069282) y [016869](https://zenodo.org/records/14069280) del mismo autor y licencia. Las cotas de los cuerpos son de OpenStreetMap; los recuadros, el reloj y el escudo van a ojo, y los recuadros de las caras norte y sur se suponen iguales a los de la oeste.
