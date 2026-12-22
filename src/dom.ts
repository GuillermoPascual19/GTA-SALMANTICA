/** Elemento de index.html por su id. Si falta es un error de programación: se avisa con su nombre. */
export function $<T extends Element = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta #${id} en index.html`);
  return el as unknown as T;
}

/**
 * Aviso a pantalla completa cuando el juego no puede seguir, con un botón para recargar. Solo se muestra el
 * primero: los siguientes suelen ser consecuencia de ese.
 */
export function showFatal(message: string) {
  const box = $('fatal');
  if (!box.hidden) return;
  $('fatal-text').textContent = message; // textContent: nunca se interpreta como HTML
  $('fatal-reload').addEventListener('click', () => location.reload());
  box.hidden = false;
  $('fatal-reload').focus();
}
