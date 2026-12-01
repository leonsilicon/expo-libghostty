import { Ghostty, Terminal, type ITheme } from 'ghostty-web';

import type {
  TerminalInputEvent,
  TerminalResizeEvent,
  TerminalTheme,
} from './ExpoLibghostty.types';
import { TerminalEffectScanner, type TerminalCursorShape } from './TerminalEffects';
import { terminalWasmUrl } from './TerminalWasm';

/** Default and bounds of `fontSize`, as on iOS and Android. */
export const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 4;
const MAX_FONT_SIZE = 64;
/** The system monospace face (SF Mono on Apple platforms), then common fallbacks. */
export const FONT_FAMILY =
  'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace';
/** The smallest grid, as on Android. */
const MIN_GRID = 2;
/** Output kept to redraw the grid when the theme changes. */
const TRANSCRIPT_LIMIT = 1024 * 1024;
/** Android's defaults: white on black. */
const DEFAULT_BACKGROUND = '#000000';
const DEFAULT_FOREGROUND = '#ffffff';

const ansiColors = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const satisfies readonly (keyof ITheme)[];

export type WebTerminalEvents = {
  onInput?: (event: TerminalInputEvent) => void;
  onResize?: (event: TerminalResizeEvent) => void;
  onBell?: () => void;
  onTitleChange?: (title: string) => void;
  onDirectoryChange?: (path: string) => void;
  /** ghostty-web's WebAssembly could not be loaded; the view stays empty. */
  onError?: (error: unknown) => void;
};

export type WebTerminalOptions = {
  fontSize?: number | undefined;
  theme?: TerminalTheme | undefined;
  readOnly?: boolean | undefined;
};

let engine: { url: string | undefined; ghostty: Promise<Ghostty> } | undefined;

/** ghostty-web's WebAssembly, loaded once per URL and shared by every view. */
export function loadGhostty() {
  const url = terminalWasmUrl();
  if (!engine || engine.url !== url) {
    const ghostty = Ghostty.load(url).catch((error: unknown) => {
      if (engine?.ghostty === ghostty) engine = undefined;
      throw error;
    });
    engine = { url, ghostty };
  }
  return engine.ghostty;
}

export function clampFontSize(size: number | undefined) {
  if (size === undefined || !Number.isFinite(size)) return DEFAULT_FONT_SIZE;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size));
}

let colorProbe: CanvasRenderingContext2D | null | undefined;

/**
 * A color in ghostty config syntax (3- or 6-digit hex with or without `#`, or a color name) as
 * `#rrggbb`, or undefined if it is not one. Names resolve through the browser's CSS colors, which
 * cover the X11 names ghostty accepts except the numbered greys.
 */
export function resolveColor(value: string) {
  const color = value.trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (hex) {
    const digits = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
    return `#${digits.toLowerCase()}`;
  }
  if (!/^[a-z]+$/i.test(color) || typeof document === 'undefined') return undefined;
  colorProbe ??= document.createElement('canvas').getContext('2d');
  if (!colorProbe) return undefined;
  // An unknown name leaves fillStyle as it was, so it reads back differently after each seed.
  colorProbe.fillStyle = '#000000';
  colorProbe.fillStyle = color;
  const first = String(colorProbe.fillStyle);
  colorProbe.fillStyle = '#ffffff';
  colorProbe.fillStyle = color;
  return first === colorProbe.fillStyle && /^#[0-9a-f]{6}$/.test(first) ? first : undefined;
}

/**
 * The theme as ghostty-web takes it. ghostty-web reads a zero color as "unset" and falls back to
 * its own default (grey text, a dark grey palette black), so a black color is nudged to #000001
 * to stay black; its default background is black already. Palette entries past the 16 ANSI
 * colors are not supported by ghostty-web and are ignored.
 */
export function ghosttyTheme(theme: TerminalTheme | undefined): ITheme {
  const result: ITheme = { background: DEFAULT_BACKGROUND, foreground: DEFAULT_FOREGROUND };
  const set = (key: keyof ITheme, value: string | null | undefined, name: string) => {
    if (value == null) return;
    const color = resolveColor(value);
    if (color) result[key] = color === '#000000' ? '#000001' : color;
    else console.warn(`expo-libghostty: ignoring invalid ${name} color "${value}"`);
  };
  set('background', theme?.background, 'background');
  set('foreground', theme?.foreground, 'foreground');
  set('cursor', theme?.cursorColor, 'cursorColor');
  set('selectionBackground', theme?.selectionBackground, 'selectionBackground');
  set('selectionForeground', theme?.selectionForeground, 'selectionForeground');
  theme?.palette?.forEach((value, index) => {
    const key = ansiColors[index];
    if (key) set(key, value, `palette[${index}]`);
  });
  return result;
}

/** The background the view paints before and around its grid. */
export function themeBackground(theme: TerminalTheme | undefined) {
  const color = theme?.background === undefined ? undefined : resolveColor(theme.background);
  return color ?? DEFAULT_BACKGROUND;
}

function sameTheme(a: ITheme, b: ITheme) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof ITheme)[]);
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

export function decodeBase64(base64: string) {
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new Error('expected base64-encoded terminal output');
  }
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

type TerminalInternals = { handleFontChange(): void };

/**
 * One terminal view's ghostty-web terminal: the grid fitted to `host`, PTY output in, input and
 * terminal effects out. React Native Web owns `host`; the terminal draws into a canvas on a layer
 * that covers it.
 */
export class WebTerminal {
  private terminal: Terminal | undefined;
  private surface: HTMLDivElement | undefined;
  private ghostty: Ghostty | undefined;
  private readonly observer: ResizeObserver | undefined;
  private grid: TerminalResizeEvent | undefined;
  private transcript: Uint8Array[] = [];
  private transcriptSize = 0;
  private cursor: { shape: TerminalCursorShape; blink: boolean } = {
    shape: 'block',
    blink: false,
  };
  private fontSize: number;
  private theme: ITheme;
  private readOnly: boolean;
  private finished = false;
  private disposed = false;
  private readonly scanner: TerminalEffectScanner;
  private readonly encoder = new TextEncoder();

  constructor(
    private readonly host: HTMLElement,
    options: WebTerminalOptions,
    private readonly events: () => WebTerminalEvents
  ) {
    this.fontSize = clampFontSize(options.fontSize);
    this.theme = ghosttyTheme(options.theme);
    this.readOnly = options.readOnly ?? false;
    this.scanner = new TerminalEffectScanner({
      bell: () => this.events().onBell?.(),
      title: (title) => this.events().onTitleChange?.(title),
      directory: (path) => this.events().onDirectoryChange?.(path),
      cursor: (shape, blink) => {
        this.cursor = { shape, blink };
        if (this.terminal) {
          this.terminal.options.cursorStyle = shape;
          this.terminal.options.cursorBlink = blink;
        }
      },
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.fit());
      this.observer.observe(host);
    }
    document.fonts?.addEventListener?.('loadingdone', this.fontsLoaded);
    loadGhostty().then(
      (ghostty) => {
        if (this.disposed) return;
        this.ghostty = ghostty;
        this.mount();
      },
      (error: unknown) => {
        if (!this.disposed) this.events().onError?.(error);
      }
    );
  }

  /** Applies changed props: font size reflows the grid, a theme change redraws it. */
  update(options: WebTerminalOptions) {
    const fontSize = clampFontSize(options.fontSize);
    if (fontSize !== this.fontSize) {
      this.fontSize = fontSize;
      if (this.terminal) {
        this.terminal.options.fontSize = fontSize;
        this.fit();
      }
    }
    const readOnly = options.readOnly ?? false;
    if (readOnly !== this.readOnly) {
      this.readOnly = readOnly;
      if (this.terminal) this.terminal.options.disableStdin = readOnly;
      this.applyReadOnly();
    }
    const theme = ghosttyTheme(options.theme);
    if (!sameTheme(theme, this.theme)) {
      this.theme = theme;
      // ghostty-web fixes a terminal's default colors when it creates it.
      if (this.terminal) {
        this.unmount();
        this.mount();
      }
    }
  }

  write(bytes: Uint8Array) {
    // ghostty-web cannot allocate an empty buffer, and throws.
    if (bytes.byteLength === 0) return;
    this.record(bytes);
    this.scanner.scan(bytes);
    this.terminal?.write(bytes);
  }

  writeText(text: string) {
    this.write(this.encoder.encode(text));
  }

  /** The PTY exited: input stops, as on Android. */
  finish(_exitCode: number) {
    this.finished = true;
  }

  dispose() {
    this.disposed = true;
    this.observer?.disconnect();
    document.fonts?.removeEventListener?.('loadingdone', this.fontsLoaded);
    this.unmount();
  }

  private mount() {
    const ghostty = this.ghostty;
    if (!ghostty) return;
    const surface = document.createElement('div');
    Object.assign(surface.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      outline: 'none',
      backgroundColor: this.theme.background,
    });
    this.host.append(surface);
    const terminal = new Terminal({
      ghostty,
      cols: this.grid?.cols ?? 80,
      rows: this.grid?.rows ?? 24,
      fontSize: this.fontSize,
      fontFamily: FONT_FAMILY,
      theme: this.theme,
      cursorStyle: this.cursor.shape,
      cursorBlink: this.cursor.blink,
      disableStdin: this.readOnly,
    });
    // ghostty-web focuses a terminal it opens; native views wait to be tapped.
    terminal.focus = () => {};
    terminal.open(surface);
    Reflect.deleteProperty(terminal, 'focus');
    terminal.onData((data) => this.input(data));
    this.terminal = terminal;
    this.surface = surface;
    this.applyReadOnly();
    // Size the grid before redrawing earlier output into it (a theme change), and report the size
    // after, since the first report flushes the writes the view held.
    const grid = this.fitGrid();
    for (const chunk of this.transcript) terminal.write(chunk);
    if (grid) this.report(grid);
  }

  private unmount() {
    this.terminal?.dispose();
    this.terminal = undefined;
    this.surface?.remove();
    this.surface = undefined;
  }

  private fit() {
    const grid = this.fitGrid();
    if (grid) this.report(grid);
  }

  /** Resizes the grid to as many whole cells as fit the host; undefined before it has a size. */
  private fitGrid(): TerminalResizeEvent | undefined {
    const terminal = this.terminal;
    const renderer = terminal?.renderer;
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!terminal || !renderer || width <= 0 || height <= 0) return undefined;
    const { width: cellWidth, height: cellHeight } = renderer.getMetrics();
    const cols = Math.max(MIN_GRID, Math.floor(width / cellWidth));
    const rows = Math.max(MIN_GRID, Math.floor(height / cellHeight));
    terminal.resize(cols, rows);
    return { cols, rows, cellWidth, cellHeight };
  }

  /** Reports a grid that differs from the last one reported. */
  private report(grid: TerminalResizeEvent) {
    const previous = this.grid;
    if (
      previous?.cols === grid.cols &&
      previous.rows === grid.rows &&
      previous.cellWidth === grid.cellWidth &&
      previous.cellHeight === grid.cellHeight
    )
      return;
    this.grid = grid;
    this.events().onResize?.(grid);
  }

  /** Display-only: out of the focus order and the accessibility tree, with pointers passing through. */
  private applyReadOnly() {
    const surface = this.surface;
    if (!surface) return;
    surface.toggleAttribute('inert', this.readOnly);
    surface.style.pointerEvents = this.readOnly ? 'none' : '';
    const focused = document.activeElement;
    if (this.readOnly && focused instanceof HTMLElement && surface.contains(focused))
      focused.blur();
  }

  private input(text: string) {
    if (this.readOnly || this.finished || !text) return;
    this.events().onInput?.({ data: encodeBase64(this.encoder.encode(text)), text });
  }

  private record(bytes: Uint8Array) {
    this.transcript.push(bytes);
    this.transcriptSize += bytes.byteLength;
    while (this.transcriptSize > TRANSCRIPT_LIMIT && this.transcript.length > 1)
      this.transcriptSize -= this.transcript.shift()?.byteLength ?? 0;
  }

  private readonly fontsLoaded = () => {
    const terminal = this.terminal;
    if (!terminal?.renderer) return;
    // A web font that finished loading changes the cell size measured before it.
    terminal.renderer.remeasureFont();
    (terminal as unknown as TerminalInternals).handleFontChange();
    this.fit();
  };
}
