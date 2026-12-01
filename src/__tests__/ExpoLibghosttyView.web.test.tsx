import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TerminalViewProps, TerminalViewRef } from '../ExpoLibghostty.types';
import TerminalView from '../ExpoLibghosttyView.web';
import { setTerminalWasmUrl } from '../TerminalWasm';
import { ghosttyTheme, resolveColor } from '../WebTerminal';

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
    renderer = {
      getMetrics: () => ({
        width: (this.options.fontSize as number) * 0.6,
        height: (this.options.fontSize as number) * 1.2,
        baseline: 10,
      }),
      remeasureFont() {},
    };

    constructor(options: Record<string, unknown>) {
      this.options = { ...options };
      this.cols = options.cols as number;
      this.rows = options.rows as number;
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

    dispose() {
      this.disposed = true;
    }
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
  it('loads ghostty-web from the configured wasm URL', async () => {
    setTerminalWasmUrl('/assets/ghostty-vt.wasm');
    await render();
    await loaded();
    expect(ghostty.load).toHaveBeenLastCalledWith('/assets/ghostty-vt.wasm');
  });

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
    setTerminalWasmUrl('/slow.wasm');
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

  it('rejects output that is not base64', async () => {
    const { ref } = await render();
    await loaded();
    await expect(ref.current!.write('not base64!')).rejects.toThrow(
      'expected base64-encoded terminal output'
    );
  });

  it('rejects imperative calls when the renderer cannot load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    setTerminalWasmUrl('/missing.wasm');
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
    expect(terminal(0).disposed).toBe(true);
    expect(terminal(1).options.theme).toMatchObject({ background: '#202020' });
    expect(decode(terminal(1).written)).toEqual(['kept']);
    expect(host.style.backgroundColor).toBe('rgb(32, 32, 32)');

    rerender({ theme: { background: '#202020' } });
    expect(ghostty.terminals).toHaveLength(2);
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
