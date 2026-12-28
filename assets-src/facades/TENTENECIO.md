# Entrada a Tentenecio desde la carretera

La primera intervención usó una foto y cinco recortes junto a la cruz. La lámina ampliada contiene siete fotos y quince paños, 1970 × 864 px y 302 844 bytes entre color y normales.

- [Luis Rogelio HM, Salamanca Capital - 029, 12 de octubre de 2011](https://commons.wikimedia.org/wiki/File:Salamanca_Capital_-_029_(31371497716).jpg), Wikimedia Commons. Recortes, rectificación, adaptación a los paños y normales bajo [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/).
- La casa baja junto a la cruz figura en Ribera del Puente, referencia 5579114TL7357H. Se usa el frente completo con puerta y dos rejas. En los cuatro paños de contención se han adaptado muestras de la piedra visible. La colocación de cada sillar es aproximada.
- Las alturas de los dos muros y la cubierta de teja son estimaciones visuales de data/relieve.json. La cruz es geometría simplificada. Se mantiene la pendiente del terreno del IGN y las fichas del resto de la cuesta.
- En tentenecio.json, barrier indica que los extremos pertenecen al eje del muro de OSM. El juego coloca el recorte sobre la cara exterior. Para regenerar los datos se usan `npm run data:build` y `npm run data:facades`.

## Encuadres de revisión

Visor del juego con campo vertical de 50°. Coordenadas en metros. Se calcula el objetivo de window.shot restando al punto de cámara (x, z) el vector dist × (sen(from), cos(from)). Las alturas up y look se miden desde el suelo del objetivo.

| Vista | x | z | from (°) | dist | up | look | Tamaño |
|---|---:|---:|---:|---:|---:|---:|---|
| Casa baja | -316 | 634.2 | 59 | 8 | 2.95 | 5.25 | 1680 × 1116 |
| Hacia la torre | -325.5 | 643.55 | -17.35 | 10.8 | 2.1 | 6.12 | 900 × 1200 |
| General | -330 | 641 | -30 | 12 | 2 | 3.6 | 1680 × 1116 |

La segunda vista se compara con [Samu, Puerta del Río IMG 1322, 12 de junio de 2009](https://commons.wikimedia.org/wiki/File:Puerta_del_R%C3%ADo_IMG_1322_(3626287245).jpg), Wikimedia Commons, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Solo es una referencia de encuadre. La fotografía es nocturna y el visor es diurno.

## Ampliación de la cuesta

Se añaden las dos caras de la esquina de Veracruz (5579113TL7357H), tres fachadas de la curva, dos testeros, el tramo alto y dos tapias. La placa de Veracruz permite reconocer el cruce. Las alturas, la orientación de la cubierta y el encaje de los testeros son estimaciones visuales. Las zonas sin una toma aprovechable mantienen su material anterior. Se han descartado imágenes nocturnas sin detalle, vegetación, peatones y vistas sin referencia suficiente.

Cámara del visor para la esquina en (−287.7, 592.5), giro 118°, distancia 10, altura 1.7 y objetivo 4.8. Subida desde (−304, 611.4), giro 322°, distancia 17, altura 1.7 y objetivo 4.2.

### Originales y licencias de los recortes

- [Luis Rogelio HM · Wikimedia Commons, Salamanca Capital - 029, 12-10-2011](https://commons.wikimedia.org/wiki/File:Salamanca_Capital_-_029_(31371497716).jpg) · CC BY-SA 2.0 https://creativecommons.org/licenses/by-sa/2.0/
- [Sergei Gussev · Wikimedia Commons · 2019-09-11](https://commons.wikimedia.org/wiki/File:Salamanca_(49520995082).jpg) · CC BY 2.0 https://creativecommons.org/licenses/by/2.0/
- [Alexkom000 · Wikimedia Commons · 28-05-2026](https://commons.wikimedia.org/wiki/File:2026-05-28_Calle_Tentenecio,_Salamanca.jpg) · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
- [D.Rovchak · Wikimedia Commons · 2017-04-08](https://commons.wikimedia.org/wiki/File:Barrio_Viejo_de_Salamanca.jpg) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
- [Jen Hunter from Los Gatos, CA, United States · Wikimedia Commons · 2014-11-01](https://commons.wikimedia.org/wiki/File:Salamanca-33_(36502399771).jpg) · CC BY 2.0 https://creativecommons.org/licenses/by/2.0/
- [Emilio J. Rodríguez Posada · Wikimedia Commons · 14-10-2022](https://commons.wikimedia.org/wiki/File:Salamanca_en_octubre_de_2022_76.jpg) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
- [Emilio J. Rodríguez Posada · Wikimedia Commons · 14-10-2022](https://commons.wikimedia.org/wiki/File:Salamanca_en_octubre_de_2022_78.jpg) · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
