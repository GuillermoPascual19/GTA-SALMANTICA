import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../../../src/input';

const fire = (t: EventTarget, type: string, props: object = {}) => t.dispatchEvent(Object.assign(new Event(type), props));
const touch = (identifier: number, clientX: number, clientY: number) => ({ changedTouches: [{ identifier, clientX, clientY }] });

let win: EventTarget, canvas: EventTarget, input: Input, onFoot: boolean;
const onKey = vi.fn(), onLook = vi.fn(), onZoom = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  onFoot = true;
  win = Object.assign(new EventTarget(), { innerWidth: 800 });
  canvas = new EventTarget();
  input = new Input(win as Window, canvas as HTMLElement, { onKey, onLook, onZoom, onFoot: () => onFoot });
});

describe('teclado', () => {
  it('mueve mientras se mantiene pulsado', () => {
    fire(win, 'keydown', { code: 'KeyW' });
    fire(win, 'keydown', { code: 'ArrowRight' });
    expect(input.move).toEqual({ x: 1, z: -1 });
    fire(win, 'keyup', { code: 'KeyW' });
    expect(input.move).toEqual({ x: 1, z: 0 });
  });

  it('avisa una vez por pulsación, no con la repetición', () => {
    fire(win, 'keydown', { code: 'KeyF' });
    fire(win, 'keydown', { code: 'KeyF', repeat: true });
    expect(onKey.mock.calls).toEqual([['KeyF']]);
  });

  it('los atajos del navegador (Ctrl+F, Cmd+V) no son teclas del juego', () => {
    fire(win, 'keydown', { code: 'KeyF', ctrlKey: true });
    fire(win, 'keydown', { code: 'KeyV', metaKey: true });
    expect(onKey).not.toHaveBeenCalled();
  });

  it('al perder el foco se suelta todo', () => {
    fire(win, 'keydown', { code: 'KeyW' });
    fire(canvas, 'touchstart', touch(1, 100, 100));
    fire(canvas, 'touchmove', touch(1, 100, 200));
    fire(win, 'blur');
    expect(input.move).toEqual({ x: 0, z: 0 });
  });
});

describe('táctil', () => {
  it('la mitad izquierda mueve, acotada, y la derecha gira la cámara', () => {
    fire(canvas, 'touchstart', touch(1, 100, 100));
    fire(canvas, 'touchmove', touch(1, 125, 500));
    expect(input.move).toEqual({ x: 0.5, z: 1 });
    fire(canvas, 'touchstart', touch(2, 700, 100));
    expect(input.looking).toBe(true);
    fire(canvas, 'touchmove', touch(2, 600, 100));
    expect(onLook).toHaveBeenCalledWith(expect.closeTo(0.6), 0);
  });

  it.each(['touchend', 'touchcancel'])('%s suelta el dedo: el personaje no sigue andando solo', (end) => {
    fire(canvas, 'touchstart', touch(1, 100, 100));
    fire(canvas, 'touchmove', touch(1, 100, 50));
    expect(input.move.z).toBe(-1);
    fire(canvas, end, touch(1, 100, 50));
    expect(input.move).toEqual({ x: 0, z: 0 });
    fire(canvas, 'touchstart', touch(2, 100, 100)); // y se puede volver a andar
    fire(canvas, 'touchmove', touch(2, 150, 100));
    expect(input.move.x).toBe(1);
  });
});

it('en la vista aérea el ratón y la rueda son del mapa', () => {
  onFoot = false;
  fire(canvas, 'pointerdown', { pointerType: 'mouse', pointerId: 1 });
  fire(canvas, 'wheel', { deltaY: 100 });
  expect(input.looking).toBe(false);
  expect(onZoom).not.toHaveBeenCalled();
});
