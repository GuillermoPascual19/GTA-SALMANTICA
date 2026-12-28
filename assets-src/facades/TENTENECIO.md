# Entrada a Tentenecio desde la carretera

Una foto en el juego, un recorte de la casa, una lámina de mampostería y un atlas de 1823 × 816 px (257 662 bytes entre color y normales).

- [Luis Rogelio HM, Salamanca Capital - 029, 12 de octubre de 2011](https://commons.wikimedia.org/wiki/File:Salamanca_Capital_-_029_(31371497716).jpg), Wikimedia Commons. Recortes, rectificación, adaptación a los paños y normales bajo [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/).
- La casa baja junto a la cruz figura en Ribera del Puente, referencia 5579114TL7357H. Se usa el frente completo con puerta y dos rejas. Los cuatro paños de contención usan `tentenecio-muro.jpg`: trozos del muro de la misma foto a escala aproximada (56 px/m), con la luz igualada y unidos por las juntas. Los tres paños exteriores comparten una lámina continua, así que la piedra no cambia de tamaño entre tramos. La colocación de cada sillar no es la real.
- Las alturas de los dos muros y la cubierta de teja son estimaciones visuales de data/relieve.json. La cruz es geometría simplificada. Se mantiene la pendiente del terreno del IGN y las fichas del resto de la cuesta.
- En tentenecio.json, barrier indica que los extremos pertenecen al eje del muro de OSM. El juego coloca el recorte sobre la cara exterior. Para regenerar los datos se usan `npm run data:build` y `npm run data:facades`.
- La Fonda Veracruz, detrás del muro, lleva su ficha en `data/fichas-fotos.json`, descrita con esta foto: revoco claro, balcones a la derecha y ventanas a la izquierda. Faltan las buhardillas y la teja. Lo que tapa el muro es supuesto.

## Encuadres de revisión

Visor del juego con campo vertical de 50°. Coordenadas en metros. Se calcula el objetivo de window.shot restando al punto de cámara (x, z) el vector dist × (sen(from), cos(from)). Las alturas up y look se miden desde el suelo del objetivo.

| Vista | x | z | from (°) | dist | up | look | Tamaño |
|---|---:|---:|---:|---:|---:|---:|---|
| Casa baja | -316 | 634.2 | 59 | 8 | 2.95 | 5.25 | 1680 × 1116 |
| Hacia la torre | -325.5 | 643.55 | -17.35 | 10.8 | 2.1 | 6.12 | 900 × 1200 |
| General | -330 | 641 | -30 | 12 | 2 | 3.6 | 1680 × 1116 |

La segunda vista se compara con [Samu, Puerta del Río IMG 1322, 12 de junio de 2009](https://commons.wikimedia.org/wiki/File:Puerta_del_R%C3%ADo_IMG_1322_(3626287245).jpg), Wikimedia Commons, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Solo es una referencia de encuadre. La fotografía es nocturna y el visor es diurno.
