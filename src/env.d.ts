/// <reference types="vite/client" />

/**
 * Variables de .env que Vite mete en el bundle. TODO lo que empieza por VITE_ acaba en el JavaScript público:
 * aquí solo va configuración del juego, nunca claves, tokens ni nada secreto.
 */
interface ImportMetaEnv {
  readonly VITE_START_PLACE?: string;
  readonly VITE_CAR_MAX_KMH?: string;
  readonly VITE_WALK_SPEED?: string;
  readonly VITE_RUN_SPEED?: string;
  readonly VITE_CAR_TAKEOVER?: string;
  readonly VITE_DEBUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// La tipografía se importa solo por su CSS (efecto secundario). TypeScript 6+ exige declararlo
// (noUncheckedSideEffectImports); se declaran solo estas rutas para no abrir la puerta a imports sin comprobar.
declare module '@fontsource/big-shoulders-display/500';
declare module '@fontsource/big-shoulders-display/800';
