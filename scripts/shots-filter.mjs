/**
 * Filtro de nombres de encuadre para shots.mjs. Compara texto, sin distinguir mayúsculas y sin crear expresiones
 * regulares con lo que se escribe en la terminal (CodeQL js/regex-injection). Admite `|` para dar varias opciones,
 * `^` al principio y `$` al final: 'conchas', '^foto-', 'conchas|clerecia', '^ribera$'. Sin filtro, pasan todos.
 * @param {string} [text]
 * @returns {(name: string) => boolean}
 */
export function shotFilter(text = '') {
  const options = text.toLowerCase().split('|').map((o) => {
    const start = o.startsWith('^'), end = o.endsWith('$');
    return { start, end, word: o.slice(start ? 1 : 0, end ? -1 : undefined) };
  });
  return (name) => {
    const n = name.toLowerCase();
    return options.some(({ start, end, word }) => {
      if (start && end) return n === word;
      if (start) return n.startsWith(word);
      return end ? n.endsWith(word) : n.includes(word);
    });
  };
}
