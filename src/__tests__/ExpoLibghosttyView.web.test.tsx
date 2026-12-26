import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TerminalViewProps, TerminalViewRef } from '../ExpoLibghostty.types';
import TerminalView from '../ExpoLibghosttyView.web';
import { setTerminalWasmUrl } from '../TerminalWasm';
import {
  cursorRects,
  fontFamilies,
  ghosttyTheme,
  resolveColor,
  themeBackground,
} from '../WebTerminal';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** A stand-in for ghostty-web: records what the view asks of it; cells are 0.6 × 1.2 em. */
const ghostty = vi.hoisted(() => {
  const terminals: FakeTerminal[] = [];
  class FakeTerminal {
    options: Record<string, unknown>;
    cols: number;
    rows: number;
    element?: HTMLElement;
    written: Uint8Array[] = [];
    focused = false;
    disposed = false;
    onDataListener?: (data: string) => void;
    fontChanges = 0;
    renderer: FakeRenderer;

    constructor(options: Record<string, unknown>) {
      this.options = { ...options };
      this.cols = options.cols as number;
      this.rows = options.rows as number;
      this.renderer = new FakeRenderer(this);
      terminals.push(this);
    }

    open(element: HTMLElement) {
      this.element = element;
      element.append(document.createElement('canvas'));
      this.focus();
    }

    focus() {
      this.focused = true;
    }

    write(bytes: Uint8Array) {
      this.written.push(bytes);
    }

    resize(cols: number, rows: number) {
      this.cols = cols;
      this.rows = rows;
    }

    onData(listener: (data: string) => void) {
      this.onDataListener = listener;
      return { dispose() {} };
    }

    handleFontChange() {
      this.fontChanges++;
    }

    dispose() {
      this.disposed = true;
    }
  }
  /** Records what is drawn, with the style each call used. */
  class FakeContext {
    fillStyle = '';
    strokeStyle = '';
    lineWidth = 1;
    font = '';
    canvas = { width: 1200, height: 800 };
    calls: unknown[][] = [];
    clearRect(...args: number[]) {
      this.calls.push(['clearRect', ...args]);
    }
    fillRect(...args: number[]) {
      this.calls.push(['fillRect', ...args, this.fillStyle]);
    }
    strokeRect(...args: number[]) {
      this.calls.push(['strokeRect', ...args, this.strokeStyle, this.lineWidth]);
    }
    fillText(text: string, x: number, y: number) {
      this.calls.push(['fillText', text, x, y, this.fillStyle, this.font]);
    }
  }
  /** ghostty-web's canvas renderer: cells are 0.6 × 1.2 em, measured from the terminal's options. */
  class FakeRenderer {
    ctx = new FakeContext();
    devicePixelRatio = 2;
    theme: Record<string, string>;
    currentBuffer: { getLine(y: number): object[] | null } | null = null;
    constructor(private readonly terminal: FakeTerminal) {
      this.theme = { cursor: '#ffffff', ...(terminal.options.theme as Record<string, string>) };
    }
    get fontSize() {
      return this.terminal.options.fontSize as number;
    }
    get fontFamily() {
      return this.terminal.options.fontFamily as string;
    }
    measureFont() {
      return { width: this.fontSize * 0.6, height: this.fontSize * 1.2, baseline: 10 };
    }
    getMetrics() {
      return this.measureFont();
    }
    remeasureFont() {}
    renderLine() {}
    renderCursor() {}
    renderScrollbar() {}
    clear() {}
  }
  return {
    Terminal: FakeTerminal,
    terminals,
    load: vi.fn<(url?: string) => Promise<object>>(),
  };
});

vi.mock('ghostty-web', () => ({
  Ghostty: { load: (url?: string) => ghostty.load(url) },
  Terminal: ghostty.Terminal,
}));

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  type Style = Record<string, unknown> | false | null | undefined | Style[];
  const flatten = (style: Style): Record<string, unknown> =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style ? { ...style } : {};
  return {
    View: ({
      ref,
      style,
      accessibilityLabel,
      testID,
    }: {
      ref?: React.Ref<HTMLDivElement>;
      style?: Style;
      accessibilityLabel?: string;
      testID?: string;
    }) =>
      createElement('div', {
        ref,
        style: flatten(style),
        'aria-label': accessibilityLabel,
        'data-testid': testID,
      }),
  };
});

let size = { width: 0, height: 0 };
const observers: ResizeObserverCallback[] = [];

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { get: () => size.width });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { get: () => size.height });
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {
      observers.push(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {
      observers.splice(observers.indexOf(this.callback), 1);
    }
  } as unknown as typeof ResizeObserver;
});

const roots: Root[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  ghostty.terminals.length = 0;
  ghostty.load.mockImplementation(async () => ({}));
  size = { width: 645, height: 490 };
  setTerminalWasmUrl(undefined);
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
});

async function render(props: TerminalViewProps = {}) {
  const ref = React.createRef<TerminalViewRef>();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const view = (next: TerminalViewProps) => <TerminalView ref={ref} {...next} />;
  act(() => root.render(view(props)));
  const host = container.firstElementChild as HTMLElement;
  return {
    ref,
    host,
    rerender: (next: TerminalViewProps) => act(() => root.render(view(next))),
  };
}

/** Lets the WebAssembly load resolve and the view mount its terminal. */
const loaded = () => act(async () => {});

const terminal = (index = 0) => ghostty.terminals[index]!;
const decode = (chunks: Uint8Array[]) => chunks.map((chunk) => new TextDecoder().decode(chunk));

describe('web TerminalView', () => {
  it('fits whole cells into the view and reports the cell size', async () => {
    const onResize = vi.fn();
    await render({ fontSize: 10, onResize });
    await loaded();
    // 645 / 6 and 490 / 12, rounded down.
    expect(onResize).toHaveBeenCalledWith({
      nativeEvent: { cols: 107, rows: 40, cellWidth: 6, cellHeight: 12 },
    });
    expect([terminal().cols, terminal().rows]).toEqual([107, 40]);
  });

  it('refits when the view resizes, reporting only changes', async () => {
    const onResize = vi.fn();
    await render({ fontSize: 10, onResize });
    await loaded();
    size = { width: 480, height: 240 };
    act(() => observers.forEach((observe) => observe([], {} as ResizeObserver)));
    act(() => observers.forEach((observe) => observe([], {} as ResizeObserver)));
    expect(onResize).toHaveBeenCalledTimes(2);
    expect(onResize).toHaveBeenLastCalledWith({
      nativeEvent: { cols: 80, rows: 20, cellWidth: 6, cellHeight: 12 },
    });
  });

  it('holds imperative calls until the first grid, then writes in order', async () => {
    let finishLoading = () => {};
    ghostty.load.mockImplementationOnce(
      () => new Promise((resolve) => (finishLoading = () => resolve({})))
    );
    const { ref } = await render();
    const writes = [ref.current!.write('aGk='), ref.current!.writeText(' there')];
    await loaded();
    expect(ghostty.terminals).toHaveLength(0);
    finishLoading();
    await loaded();
    await Promise.all(writes);
    expect(decode(terminal().written)).toEqual(['hi', ' there']);
  });

  it('accepts empty output, which ghostty-web cannot write', async () => {
    const { ref } = await render();
    await loaded();
    await ref.current!.writeText('');
    await ref.current!.write('');
    expect(terminal().written).toEqual([]);
  });

  it('writes bytes as they are, even part of a character', async () => {
    const { ref } = await render();
    await loaded();
    await ref.current!.writeBytes(new Uint8Array([0xe2, 0x94]));
    await ref.current!.writeBytes(new Uint8Array([0x80]));
    expect(terminal().written).toEqual([new Uint8Array([0xe2, 0x94]), new Uint8Array([0x80])]);
  });

  it('rejects output that is not base64', async () => {
    const { ref } = await render();
    await loaded();
    await expect(ref.current!.write('not base64!')).rejects.toThrow(
      'expected base64-encoded terminal output'
    );
  });

  it('rejects imperative calls when the renderer cannot load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    ghostty.load.mockRejectedValueOnce(new Error('404'));
    const { ref } = await render();
    const pending = expect(ref.current!.writeText('lost')).rejects.toThrow('404');
    await loaded();
    await pending;
    await expect(ref.current!.finish(0)).rejects.toThrow('404');
    error.mockRestore();
  });

  it('does not take focus when it mounts', async () => {
    await render();
    await loaded();
    expect(terminal().focused).toBe(false);
    terminal().focus();
    expect(terminal().focused).toBe(true);
  });

  it('forwards typed input as base64 and UTF-8 text until the PTY finishes', async () => {
    const onInput = vi.fn();
    const { ref } = await render({ onInput });
    await loaded();
    act(() => terminal().onDataListener!('é\r'));
    expect(onInput).toHaveBeenCalledWith({ nativeEvent: { data: 'w6kN', text: 'é\r' } });

    await act(() => ref.current!.finish(0));
    act(() => terminal().onDataListener!('x'));
    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it('is display-only when readOnly: inert, no input, pointers pass through', async () => {
    const onInput = vi.fn();
    const { host, rerender } = await render({ readOnly: true, onInput });
    await loaded();
    const surface = terminal().element!;
    expect(surface.hasAttribute('inert')).toBe(true);
    expect(host.style.pointerEvents).toBe('none');
    expect(terminal().options.disableStdin).toBe(true);
    act(() => terminal().onDataListener!('x'));
    expect(onInput).not.toHaveBeenCalled();

    rerender({ readOnly: false, onInput });
    expect(surface.hasAttribute('inert')).toBe(false);
    expect(host.style.pointerEvents).toBe('');
    act(() => terminal().onDataListener!('x'));
    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it('reports the bell, title and directory the output sets', async () => {
    const onBell = vi.fn();
    const onTitleChange = vi.fn();
    const onDirectoryChange = vi.fn();
    const { ref } = await render({ onBell, onTitleChange, onDirectoryChange });
    await loaded();
    await act(() => ref.current!.writeText('\x1b]0;build\x07\x1b]7;file:///tmp\x07'));
    expect(onTitleChange).toHaveBeenCalledWith({ nativeEvent: { title: 'build' } });
    expect(onDirectoryChange).toHaveBeenCalledWith({ nativeEvent: { path: 'file:///tmp' } });
    expect(onBell).not.toHaveBeenCalled();
    await act(() => ref.current!.writeText('\x07'));
    expect(onBell).toHaveBeenCalledWith({ nativeEvent: {} });
  });

  it('draws the cursor shape the output asks for', async () => {
    const { ref } = await render();
    await loaded();
    await act(() => ref.current!.writeText('\x1b[5 q'));
    expect(terminal().options).toMatchObject({ cursorStyle: 'bar', cursorBlink: true });
  });

  it('applies font size changes live, clamped to 4–64', async () => {
    const onResize = vi.fn();
    const { rerender } = await render({ fontSize: 10, onResize });
    await loaded();
    rerender({ fontSize: 100, onResize });
    expect(terminal().options.fontSize).toBe(64);
    expect(ghostty.terminals).toHaveLength(1);
    expect(onResize).toHaveBeenLastCalledWith({
      nativeEvent: expect.objectContaining({ cols: 16, rows: 6 }),
    });
  });

  it('redraws its output in a new terminal when the theme changes', async () => {
    const { ref, rerender, host } = await render({ theme: { background: '#101010' } });
    await loaded();
    await act(() => ref.current!.writeText('kept'));
    rerender({ theme: { background: '202020' } });
    // The old terminal stays up, and takes output, until the new one can replace it.
    expect(terminal(0).disposed).toBe(false);
    await act(() => ref.current!.writeText('late'));
    await loaded();
    expect(terminal(0).disposed).toBe(true);
    expect(terminal(1).options.theme).toMatchObject({ background: '#202020' });
    expect(decode(terminal(1).written)).toEqual(['kept', 'late']);
    expect(host.style.backgroundColor).toBe('rgb(32, 32, 32)');

    rerender({ theme: { background: '#202020' } });
    await loaded();
    expect(ghostty.terminals).toHaveLength(2);
  });

  it('mounts only the last of several theme changes', async () => {
    const { rerender } = await render({ theme: { background: '#101010' } });
    await loaded();
    rerender({ theme: { background: '#202020' } });
    rerender({ theme: { background: '#303030' } });
    await loaded();
    expect(ghostty.terminals).toHaveLength(2);
    expect(terminal(1).options.theme).toMatchObject({ background: '#303030' });
  });

  it('keeps a working terminal when its replacement cannot load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ref, rerender } = await render({ theme: { background: '#101010' } });
    await loaded();
    ghostty.load.mockRejectedValueOnce(new Error('404'));
    rerender({ theme: { background: '#202020' } });
    await loaded();
    await act(() => ref.current!.writeText('still here'));
    expect(terminal(0).disposed).toBe(false);
    expect(decode(terminal(0).written)).toEqual(['still here']);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe('web TerminalView styling', () => {
  const calls = () => terminal().renderer.ctx.calls;
  /** The view lays out at `width` × `height` CSS pixels, which `clientWidth` rounds. */
  const resize = (width: number, height: number) => {
    size = { width: Math.round(width), height: Math.round(height) };
    act(() => observers.forEach((observe) => observe([], {} as ResizeObserver)));
  };

  it('draws every cell the size `cell` asks for, at whole device pixels', async () => {
    const onResize = vi.fn();
    await render({ fontSize: 10, cell: { width: 7.3, height: 15.26, baseline: 12 }, onResize });
    await loaded();
    // 7.3 and 15.26 at 2 device pixels per CSS pixel: 7.5 and 15.5.
    expect(terminal().renderer.getMetrics()).toEqual({ width: 7.5, height: 15.5, baseline: 12 });
    expect(onResize).toHaveBeenLastCalledWith({
      nativeEvent: { cols: 86, rows: 31, cellWidth: 7.5, cellHeight: 15.5 },
    });
    // A view sized to a grid of these cells, at fractional CSS pixels, holds exactly that grid.
    resize(81 * 7.5, 25 * 15.5);
    expect([terminal().cols, terminal().rows]).toEqual([81, 25]);
    resize(81 * 7.5 - 2, 25 * 15.5 - 2);
    expect([terminal().cols, terminal().rows]).toEqual([80, 24]);
  });

  it('keeps the font baseline centered in a cell without one', async () => {
    const { rerender } = await render({ fontSize: 10, cell: { width: 6, height: 15 } });
    await loaded();
    // The font's own cell is 12 px tall with its baseline at 10.
    expect(terminal().renderer.getMetrics().baseline).toBe(11.5);
    rerender({ fontSize: 10 });
    expect(terminal().renderer.getMetrics()).toEqual({ width: 6, height: 12, baseline: 10 });
  });

  it('leaves a translucent default background to the view', async () => {
    const { host, rerender } = await render({
      fontSize: 10,
      theme: { background: '#102030' },
      backgroundOpacity: 0.5,
    });
    await loaded();
    expect(host.style.backgroundColor).toBe('rgba(16, 32, 48, 0.5)');
    expect(terminal().options.theme).toMatchObject({ background: 'rgba(0, 0, 0, 0)' });
    expect(terminal().element!.style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    // Each row is cleared before ghostty-web paints it, so translucent fills never stack.
    terminal().renderer.renderLine([], 2, 10);
    expect(calls()).toEqual([['clearRect', 0, 24, 60, 12]]);

    rerender({ fontSize: 10, theme: { background: '#102030' }, backgroundOpacity: 1 });
    await loaded();
    expect(terminal(0).disposed).toBe(true);
    expect(terminal(1).options.theme).toMatchObject({ background: '#102030' });
    expect(host.style.backgroundColor).toBe('rgb(16, 32, 48)');
  });

  it('draws the cursor style it is given over the one the output asks for', async () => {
    const theme = { background: '#101010', cursorColor: '#ff0000' };
    const { ref, rerender } = await render({
      fontSize: 10,
      theme,
      cursorStyle: 'bar',
      cursorThickness: 1.5,
    });
    await loaded();
    await act(() => ref.current!.writeText('\x1b[4 q'));
    expect(terminal().options.cursorStyle).toBe('bar');
    terminal().renderer.renderCursor(2, 1);
    expect(calls()).toEqual([['fillRect', 12, 12, 1.5, 12, '#ff0000']]);

    rerender({ fontSize: 10, theme, cursorStyle: 'block_hollow', cursorThickness: 2 });
    calls().length = 0;
    terminal().renderer.renderCursor(2, 1);
    // The outline stays inside the cell.
    expect(calls()).toEqual([['strokeRect', 13, 13, 4, 10, '#ff0000', 2]]);

    rerender({ fontSize: 10, theme });
    calls().length = 0;
    terminal().renderer.renderCursor(2, 1);
    // Without a style, the output's underline, as thick as ghostty-web draws it.
    expect(calls()).toEqual([['fillRect', 12, 22, 6, 2, '#ff0000']]);
  });

  it('draws the character under a block cursor in the background color', async () => {
    await render({ fontSize: 10, fontFamily: 'Mono', theme: { background: '#101010' } });
    await loaded();
    const cell = (char: string) => ({ codepoint: char.codePointAt(0), grapheme_len: 0 });
    terminal().renderer.currentBuffer = { getLine: () => [cell(' '), cell(' '), cell('x')] };
    terminal().renderer.renderCursor(2, 1);
    expect(calls()).toEqual([
      ['fillRect', 12, 12, 6, 12, '#ffffff'],
      ['fillText', 'x', 12, 22, '#101010', '10px Mono'],
    ]);
    calls().length = 0;
    terminal().renderer.renderCursor(1, 1);
    expect(calls()).toEqual([['fillRect', 6, 12, 6, 12, '#ffffff']]);
  });

  it('reports when the cursor moves to another cell', async () => {
    const onCursorMove = vi.fn();
    await render({ onCursorMove });
    await loaded();
    act(() => {
      terminal().renderer.renderCursor(3, 4);
      terminal().renderer.renderCursor(3, 4);
      terminal().renderer.renderCursor(5, 4);
    });
    expect(onCursorMove.mock.calls).toEqual([
      [{ nativeEvent: { col: 3, row: 4 } }],
      [{ nativeEvent: { col: 5, row: 4 } }],
    ]);
  });

  it('loads every font it is given, fallbacks included, and draws with them', async () => {
    const fonts = {
      load: vi.fn(async () => []),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      const family = '"VRCode Mono", Symbols, monospace';
      const { rerender } = await render({ fontSize: 12, fontFamily: family });
      await loaded();
      expect(fonts.load.mock.calls).toEqual([
        ['12px "VRCode Mono"'],
        ['12px Symbols'],
        ['12px monospace'],
      ]);
      expect(terminal().options.fontFamily).toBe(family);
      rerender({ fontSize: 12, fontFamily: 'Other' });
      expect(terminal().options.fontFamily).toBe('Other');
      expect(fonts.load).toHaveBeenLastCalledWith('12px Other');
      expect(ghostty.terminals).toHaveLength(1);
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('takes focus when asked, unless it is read-only', async () => {
    const { ref, rerender } = await render({ readOnly: true });
    await loaded();
    await ref.current!.focus();
    expect(terminal().focused).toBe(false);
    rerender({ readOnly: false });
    await ref.current!.focus();
    expect(terminal().focused).toBe(true);
  });
});

describe('web styling helpers', () => {
  it('splits a CSS font-family list, keeping quoted names whole', () => {
    expect(fontFamilies(' "A, B" , \'C\',D ,monospace')).toEqual([
      '"A, B"',
      "'C'",
      'D',
      'monospace',
    ]);
  });

  it('paints the default background at its opacity', () => {
    expect(themeBackground({ background: '#ff8000' }, 0.25)).toBe('rgba(255, 128, 0, 0.25)');
    expect(themeBackground({ background: '#ff8000' }, 7)).toBe('#ff8000');
    expect(themeBackground(undefined, Number.NaN)).toBe('#000000');
  });

  it('places bar, underline and hollow cursors as ghostty does', () => {
    const cell = { width: 10, height: 20 };
    expect(cursorRects('bar', cell, 3)).toMatchObject({ kind: 'fill', x: 0, width: 3, height: 20 });
    expect(cursorRects('underline', cell, 3)).toMatchObject({ y: 17, width: 10, height: 3 });
    expect(cursorRects('block_hollow', cell, 2)).toMatchObject({
      kind: 'outline',
      x: 1,
      y: 1,
      width: 8,
      height: 18,
    });
    expect(cursorRects('block', cell, 3)).toMatchObject({ kind: 'fill', width: 10, height: 20 });
    // ghostty-web's own thickness when none is given.
    expect(cursorRects('bar', cell, undefined).width).toBe(2);
    expect(cursorRects('underline', { width: 10, height: 40 }, undefined).height).toBe(6);
  });
});

describe('web theme', () => {
  it('accepts ghostty hex colors with or without #', () => {
    expect(resolveColor('abc')).toBe('#aabbcc');
    expect(resolveColor('#15181D')).toBe('#15181d');
    expect(resolveColor('#12345')).toBeUndefined();
  });

  it('maps the theme and keeps black black', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(
      ghosttyTheme({
        foreground: '#000000',
        cursorColor: 'ffffff',
        palette: ['#000000', null, '#ff0000', 'not a color'],
      })
    ).toEqual({
      background: '#000000',
      foreground: '#000001',
      cursor: '#ffffff',
      black: '#000001',
      green: '#ff0000',
    });
    expect(warn).toHaveBeenCalledWith(
      'expo-libghostty: ignoring invalid palette[3] color "not a color"'
    );
    warn.mockRestore();
  });

  it('defaults to white on black, as on Android', () => {
    expect(ghosttyTheme(undefined)).toEqual({ background: '#000000', foreground: '#ffffff' });
  });
});
