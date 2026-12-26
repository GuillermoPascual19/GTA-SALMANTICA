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
