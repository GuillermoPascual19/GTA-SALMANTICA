# Rendimiento de la tanda 2

La prueba usa Chrome con ANGLE y Direct3D 11 sobre Intel UHD Graphics (0xA7A8), identificada por WebGL mediante `WEBGL_debug_renderer_info`. El juego ve ocho hilos. La ventana es de 1536 × 864 píxeles CSS con escala 1,25 (1920 × 1080 físicos). La resolución interna se adapta durante la partida.

La carga se mide desde la navegación hasta que aparece el HUD. Se sirve la compilación local por la interfaz de bucle local, sin red externa. Los FPS pueden estar limitados por la frecuencia de la pantalla.

## Procedimiento

Con el equipo enchufado y sin otras aplicaciones pesadas, ejecutar desde PowerShell con Node 22 y los datos generados.

```powershell
npm.cmd run build
$env:GL = 'd3d11'
1..3 | ForEach-Object { node scripts/bench-fps.mjs --gpu --label=base-$_ }
```

Cada escena dura seis segundos. Se toma la mediana de tres ejecuciones para cada columna. El p95 es el percentil 95 del tiempo entre fotogramas. Las llamadas y los miles de vértices se cuentan por fotograma, separando la pasada de pantalla de la de sombras. Si el p95 o los vértices aumentan más del 10 %, se repite la medición para comprobarlo.

El atajo 2 lleva a Ieronimus en estos datos. La última escena usa el encuadre del visor `catedral-oeste` para situar al jugador a 34 m de la portada, en (−249,84, 472,80), mirando hacia (−217, 464). El encuadre de prueba se activa con `?bench=1`.

La prueba de detección con batería y escenas de dos segundos queda excluida.

## Base

Carga local en segundos, con mediana de **16.675 s** (16.675 / 15.762 / 21.387).

| Escena | FPS | p95 (ms) | Llamadas | kVértices | Llamadas sombras | kVértices sombras | Lienzo |
|---|---:|---:|---:|---:|---:|---:|---|
| a pie, Plaza Mayor (quieto) | 29.6 | 50.1 | 727 | 10968 | 96 | 4192 | 1056x594 |
| a pie, corriendo | 30.1 | 49.7 | 708 | 10570 | 98 | 4113 | 1056x594 |
| en coche | 28.7 | 50 | 777 | 12499 | 91 | 3773 | 1056x594 |
| vista aérea | 25.2 | 50.2 | 872 | 14254 | 269 | 6415 | 1056x594 |
| a pie, Catedral oeste | 26.3 | 50.2 | 784 | 12615 | 90 | 3515 | 1056x594 |

Las cinco escenas quedan por debajo de los 50 FPS que busca la resolución adaptativa, incluso al 55 % de resolución. Las tres ejecuciones terminaron sin errores de página.

## Tentenecio

Se añadieron 10 fichas a partir de las fotos del Catastro del 29 de julio de 2014. Quedan 0 marcadas con `?`. Se conservaron las dos fichas previas. La referencia 5780102TL7358B, claustro de la Catedral, quedó fuera de la intervención. No se incorporaron fotos al juego.

Las fichas distinguen piedra, revoco y ladrillo, pero no reproducen la balaustrada de piedra, los entramados de madera, los toldos pequeños ni el zócalo de piezas de varios colores. Una sola ficha no describe por separado los dos lados de una esquina. En la cuesta faltan algunos huecos bajos y en ciertos ángulos el visor queda detrás de muros vecinos. En el juego, la cámara en tercera persona puede atravesar una pared cercana y dejar rejas visibles sin su muro.

Carga local en segundos, con mediana de **22.059 s** (22.059 / 22.063 / 21.302).

| Escena | FPS | p95 (ms) | Llamadas | kVértices | Llamadas sombras | kVértices sombras | Lienzo |
|---|---:|---:|---:|---:|---:|---:|---|
| a pie, Plaza Mayor (quieto) | 29.2 | 50 | 727 | 10967 | 96 | 4191 | 1056x594 |
| a pie, corriendo | 30.3 | 50 | 708 | 10580 | 98 | 4117 | 1056x594 |
| en coche | 28.2 | 50.1 | 780 | 12585 | 93 | 3867 | 1056x594 |
| vista aérea | 25.2 | 50.3 | 873 | 14241 | 270 | 6402 | 1056x594 |
| a pie, Catedral oeste | 26.3 | 50.2 | 784 | 12525 | 90 | 3424 | 1056x594 |

La mediana de carga aumentó 5,384 s (+32,3 %). Las pasadas de referencia variaron entre 15,762 y 21,387 s. Las series consecutivas no aíslan el efecto de las fichas sobre la carga. Los FPS variaron entre −0,5 y +0,2 respecto a la base. El mayor incremento de p95 fue de 0,3 ms corriendo y el de vértices de pantalla fue del 0,69 % en coche. Ninguna escena superó el umbral del 10 %, tampoco en la pasada de sombras. Las cinco escenas miden el juego en conjunto y no incluyen un recorrido por Tentenecio.

### Correcciones de Tentenecio

5778332 y 5778333 tienen menos de 4 m de frente y en el bajo solo cabe un hueco: su ficha deja la puerta y pierde la ventana. 5780105 no se ha tocado: sus dos puertas se ven en el lado del patio, y el lateral a la cuesta es ciego.

## Paseo de Canalejas

33 fichas nuevas y 2 referencias nuevas marcadas con `?`. Se conservaron las cuatro fichas anteriores. En 6488301 los árboles tapan el edificio y en 6485712 no se distingue el frente detrás del cerramiento. Las fichas simplifican los cambios de material, toldos, cierres parciales de terrazas y esquinas. Las vistas automáticas de 6486107, 6486109 y 6382203 no permiten comprobar todo el frente por la selección del tramo y los volúmenes vecinos. Se revisaron también vistas desde la calzada.

## Carmelitas y Mirat

17 fichas nuevas y 1 referencias nuevas marcadas con `?`. Se añadieron 13 fichas entre el paseo y la plaza de Carmelitas y 4 en la avenida de Mirat. Se conservaron dos revisadas. Para 5891715 el servicio del Catastro volvió a entregar una respuesta vacía. Las terrazas curvas, franjas de piedra de distinto color, balcones acristalados parcialmente y arcos pareados son aproximaciones. En 6089502 el visor muestra un paño secundario sin la terraza central.

## Calderón de la Barca y Arcediano

9 fichas nuevas y 0 referencias nuevas marcadas con `?`. Cuatro fichas corresponden a Calderón de la Barca y cinco a Arcediano. En Libreros se mantuvieron las 24 referencias existentes, incluida 5581724 con `?`. Se excluyeron las cuatro pendientes del Patio de Escuelas (5581711 a 5581714), clasificadas como universidad en los datos de la ciudad. Los esgrafiados, los huecos de semisótano y los diferentes niveles de los portales en cuesta se representan de forma aproximada. No se incorporaron fotografías del Catastro al juego.

## Pendiente

- No hay medida de FPS ni de carga posterior a Tentenecio. Faltan las fichas de estas calles, las fotos de Canalejas y el muro de Tentenecio.
- Fichas marcadas con `?` en esta tanda: 5891715, 6485712 y 6488301 (esta última lleva foto en el café).
- Patio de Escuelas (5581711 a 5581714) sin revisar.
