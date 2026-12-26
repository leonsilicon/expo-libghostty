import { Ghostty, Terminal, type GhosttyCell, type ITheme } from 'ghostty-web';

import type {
  TerminalCell,
  TerminalCursorEvent,
  TerminalCursorStyle,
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
  onCursorMove?: (event: TerminalCursorEvent) => void;
  /** ghostty-web's WebAssembly could not be loaded; the view stays empty. */
  onError?: (error: unknown) => void;
};

export type WebTerminalOptions = {
  fontSize?: number | undefined;
  fontFamily?: string | undefined;
  cell?: TerminalCell | undefined;
  theme?: TerminalTheme | undefined;
  backgroundOpacity?: number | undefined;
  cursorStyle?: TerminalCursorStyle | undefined;
  cursorThickness?: number | undefined;
  readOnly?: boolean | undefined;
};

/** A cell's size and baseline in CSS pixels, as ghostty-web's renderer measures one. */
type CellMetrics = { width: number; height: number; baseline: number };

/**
 * The parts of ghostty-web's canvas renderer the view replaces: its font measure (for `cell`), its
 * cursor (shapes, thickness and the character under a block) and its clears (for a translucent
 * background, which a fill alone would stack on the previous frame). They are private in its types.
 */
type CanvasRenderer = {
  ctx: CanvasRenderingContext2D;
  fontSize: number;
  fontFamily: string;
  devicePixelRatio: number;
  theme: ITheme;
  currentBuffer: {
    getLine(y: number): GhosttyCell[] | null;
    getGraphemeString?(y: number, x: number): string;
  } | null;
  measureFont(): CellMetrics;
  remeasureFont(): void;
  getMetrics(): CellMetrics;
  renderLine(cells: GhosttyCell[], y: number, cols: number): void;
  renderCursor(x: number, y: number): void;
  renderScrollbar(...args: unknown[]): void;
  clear(): void;
};

/** A default background ghostty-web leaves unpainted: the view paints it, at its opacity. */
const CLEAR = 'rgba(0, 0, 0, 0)';

export function clampOpacity(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

/** `#rrggbb` at `opacity` (0–1) as a CSS color. */
export function withOpacity(color: string, opacity: number) {
  if (opacity >= 1) return color;
  const value = Number.parseInt(color.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

/** The families in a CSS `font-family` list, each as written (quoted or not). */
export function fontFamilies(list: string) {
  const families: string[] = [];
  let current = '';
  let quote: string | undefined;
  for (const char of list) {
    if (quote) {
      current += char;
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ',') {
      families.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  families.push(current.trim());
  return families.filter(Boolean);
}

/**
 * The cursor as ghostty draws it, in the renderer's CSS pixels: rectangles to fill, or one to
 * outline for a hollow block. Without a thickness, bars and underlines keep ghostty-web's own
 * (15% of the cell, at least 2 px) and a hollow block is outlined at 1 px.
 */
export function cursorRects(
  style: TerminalCursorStyle,
  { width, height }: { width: number; height: number },
  thickness: number | undefined
): { kind: 'fill' | 'outline'; x: number; y: number; width: number; height: number; line: number } {
  switch (style) {
    case 'bar': {
      const line = thickness ?? Math.max(2, Math.floor(width * 0.15));
      return { kind: 'fill', x: 0, y: 0, width: line, height, line };
    }
    case 'underline': {
      const line = thickness ?? Math.max(2, Math.floor(height * 0.15));
      return { kind: 'fill', x: 0, y: height - line, width, height: line, line };
    }
    case 'block_hollow': {
      const line = thickness ?? 1;
      // The stroke is centered on the path: inset it by half so it stays inside the cell.
      return {
        kind: 'outline',
        x: line / 2,
        y: line / 2,
        width: width - line,
        height: height - line,
        line,
      };
    }
    default:
      return { kind: 'fill', x: 0, y: 0, width, height, line: 0 };
  }
}

let compiled: { url: string; module: Promise<WebAssembly.Module> } | undefined;

async function compile(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  return WebAssembly.compile(await response.arrayBuffer());
}

/**
 * A ghostty-web engine for one terminal, with a WebAssembly memory of its own.
 *
 * Terminals must not share one. ghostty takes a new page's memory to be zeroed, as an operating
 * system's is, but WebAssembly hands freed memory out again as it was left, so a new terminal's
 * blank cells would show the text of a terminal closed before it.
 *
 * The file `setTerminalWasmUrl` names is fetched and compiled once. ghostty-web only hands out its
 * embedded copy as a ready engine, so that one is compiled for every terminal.
 */
export async function loadGhostty() {
  const url = terminalWasmUrl();
  if (url === undefined) return Ghostty.load();
  if (compiled?.url !== url) {
    const module = compile(url).catch((error: unknown) => {
      if (compiled?.module === module) compiled = undefined;
      throw error;
    });
    compiled = { url, module };
  }
  const instance = await WebAssembly.instantiate(await compiled.module, {
    env: {
      log: (start: number, length: number) => {
        const { buffer } = instance.exports.memory as WebAssembly.Memory;
        const message = new TextDecoder().decode(new Uint8Array(buffer, start, length));
        console.log('[ghostty-vt]', message);
      },
    },
  });
  return new Ghostty(instance);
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

/**
 * The background the view paints before and around its grid, and behind it too when the default
 * background is translucent.
 */
export function themeBackground(theme: TerminalTheme | undefined, backgroundOpacity?: number) {
  const color = theme?.background === undefined ? undefined : resolveColor(theme.background);
  return withOpacity(color ?? DEFAULT_BACKGROUND, clampOpacity(backgroundOpacity));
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

type TerminalInternals = { handleFontChange(): void; renderer?: CanvasRenderer };

/**
 * One terminal view's ghostty-web terminal: the grid fitted to `host`, PTY output in, input and
 * terminal effects out. React Native Web owns `host`; the terminal draws into a canvas on a layer
 * that covers it.
 */
export class WebTerminal {
  private terminal: Terminal | undefined;
  private surface: HTMLDivElement | undefined;
  private engine: Promise<Ghostty> | undefined;
  private readonly observer: ResizeObserver | undefined;
  private grid: TerminalResizeEvent | undefined;
  private transcript: Uint8Array[] = [];
  private transcriptSize = 0;
  private cursor: { shape: TerminalCursorShape; blink: boolean } = {
    shape: 'block',
    blink: false,
  };
  private lastCursor: TerminalCursorEvent | undefined;
  private fontSize: number;
  private fontFamily: string;
  private cell: TerminalCell | undefined;
  private theme: ITheme;
  private backgroundOpacity: number;
  private cursorStyle: TerminalCursorStyle | undefined;
  private cursorThickness: number | undefined;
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
    this.fontFamily = options.fontFamily?.trim() || FONT_FAMILY;
    this.cell = validCell(options.cell);
    this.theme = ghosttyTheme(options.theme);
    this.backgroundOpacity = clampOpacity(options.backgroundOpacity);
    this.cursorStyle = options.cursorStyle;
    this.cursorThickness = validThickness(options.cursorThickness);
    this.readOnly = options.readOnly ?? false;
    this.scanner = new TerminalEffectScanner({
      bell: () => this.events().onBell?.(),
      title: (title) => this.events().onTitleChange?.(title),
      directory: (path) => this.events().onDirectoryChange?.(path),
      cursor: (shape, blink) => {
        this.cursor = { shape, blink };
        this.applyCursor();
      },
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.fit());
      this.observer.observe(host);
    }
    document.fonts?.addEventListener?.('loadingdone', this.fontsLoaded);
    this.loadFonts();
    this.load();
  }

  /**
   * Applies changed props: the font and cell reflow the grid, a theme or background opacity change
   * redraws it, cursor changes show on the next frame.
   */
  update(options: WebTerminalOptions) {
    const fontSize = clampFontSize(options.fontSize);
    const fontFamily = options.fontFamily?.trim() || FONT_FAMILY;
    const cell = validCell(options.cell);
    const cellChanged =
      cell?.width !== this.cell?.width ||
      cell?.height !== this.cell?.height ||
      cell?.baseline !== this.cell?.baseline;
    this.cell = cell;
    const fontChanged = fontFamily !== this.fontFamily || fontSize !== this.fontSize;
    if (fontFamily !== this.fontFamily) {
      this.fontFamily = fontFamily;
      this.loadFonts();
      if (this.terminal) this.terminal.options.fontFamily = fontFamily;
    }
    if (fontSize !== this.fontSize) {
      this.fontSize = fontSize;
      if (this.terminal) this.terminal.options.fontSize = fontSize;
    }
    if (cellChanged && this.terminal) this.remeasure();
    if (fontChanged || cellChanged) this.fit();
    const readOnly = options.readOnly ?? false;
    if (readOnly !== this.readOnly) {
      this.readOnly = readOnly;
      if (this.terminal) this.terminal.options.disableStdin = readOnly;
      this.applyReadOnly();
    }
    const cursorStyle = options.cursorStyle;
    const cursorThickness = validThickness(options.cursorThickness);
    if (cursorStyle !== this.cursorStyle || cursorThickness !== this.cursorThickness) {
      this.cursorStyle = cursorStyle;
      this.cursorThickness = cursorThickness;
      this.applyCursor();
      this.redraw();
    }
    const theme = ghosttyTheme(options.theme);
    const backgroundOpacity = clampOpacity(options.backgroundOpacity);
    if (!sameTheme(theme, this.theme) || backgroundOpacity !== this.backgroundOpacity) {
      this.theme = theme;
      this.backgroundOpacity = backgroundOpacity;
      // ghostty-web fixes a terminal's default colors when it creates it.
      if (this.terminal) this.load();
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

  /** Takes keyboard focus, as a click on the terminal does. */
  focus() {
    if (!this.readOnly) this.terminal?.focus();
  }

  dispose() {
    this.disposed = true;
    this.observer?.disconnect();
    document.fonts?.removeEventListener?.('loadingdone', this.fontsLoaded);
    this.unmount();
  }

  /** The theme ghostty-web draws with: a translucent default background is left to the view. */
  private terminalTheme(): ITheme {
    return this.backgroundOpacity < 1 ? { ...this.theme, background: CLEAR } : this.theme;
  }

  /**
   * Mounts a terminal on an engine of its own. The terminal it replaces stays up, and takes
   * output, until that engine is ready.
   */
  private load() {
    const engine = loadGhostty();
    this.engine = engine;
    engine.then(
      (ghostty) => {
        if (this.disposed || this.engine !== engine) return;
        this.unmount();
        this.mount(ghostty);
      },
      (error: unknown) => {
        if (this.disposed || this.engine !== engine) return;
        // A terminal that could not be replaced still works, in its old colors.
        if (this.terminal) console.error('expo-libghostty: could not apply the theme', error);
        else this.events().onError?.(error);
      }
    );
  }

  private mount(ghostty: Ghostty) {
    const theme = this.terminalTheme();
    const surface = document.createElement('div');
    Object.assign(surface.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      outline: 'none',
      backgroundColor: theme.background,
    });
    this.host.append(surface);
    const terminal = new Terminal({
      ghostty,
      cols: this.grid?.cols ?? 80,
      rows: this.grid?.rows ?? 24,
      fontSize: this.fontSize,
      fontFamily: this.fontFamily,
      theme,
      cursorStyle: ghosttyCursorShape(this.shownCursor()),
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
    this.patchRenderer();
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

  private renderer() {
    return (this.terminal as unknown as TerminalInternals | undefined)?.renderer;
  }

  /**
   * Replaces the renderer's font measure, cursor and clears; see `CanvasRenderer`. ghostty-web
   * draws everything else itself.
   */
  private patchRenderer() {
    const renderer = this.renderer();
    if (!renderer) return;
    const measure = renderer.measureFont.bind(renderer);
    renderer.measureFont = () => {
      const font = measure();
      const cell = this.cell;
      if (!cell) return font;
      // Whole device pixels, so cell backgrounds tile without seams.
      const ratio = renderer.devicePixelRatio || 1;
      const snap = (value: number) => Math.max(1, Math.round(value * ratio)) / ratio;
      const width = snap(cell.width);
      const height = snap(cell.height);
      return {
        width,
        height,
        baseline: cell.baseline ?? font.baseline + (height - font.height) / 2,
      };
    };
    const renderLine = renderer.renderLine.bind(renderer);
    renderer.renderLine = (cells, y, cols) => {
      const { width, height } = renderer.getMetrics();
      renderer.ctx.clearRect(0, y * height, cols * width, height);
      renderLine(cells, y, cols);
    };
    const clear = renderer.clear.bind(renderer);
    renderer.clear = () => {
      renderer.ctx.clearRect(0, 0, renderer.ctx.canvas.width, renderer.ctx.canvas.height);
      clear();
    };
    const renderScrollbar = renderer.renderScrollbar.bind(renderer);
    renderer.renderScrollbar = (...args) => {
      // The scrollbar repaints its strip with the background before drawing.
      const canvas = renderer.ctx.canvas;
      const ratio = renderer.devicePixelRatio || 1;
      const right = canvas.width / ratio;
      renderer.ctx.clearRect(right - 14, 0, 14, canvas.height / ratio);
      renderScrollbar(...args);
    };
    renderer.renderCursor = (x, y) => this.drawCursor(renderer, x, y);
    if (this.cell) this.remeasure();
  }

  private remeasure() {
    const terminal = this.terminal;
    if (!terminal?.renderer) return;
    terminal.renderer.remeasureFont();
    (terminal as unknown as TerminalInternals).handleFontChange();
  }

  /** Draws every row again, for a cursor change the renderer would not notice. */
  private redraw() {
    (this.terminal as unknown as TerminalInternals | undefined)?.handleFontChange();
  }

  private shownCursor(): TerminalCursorStyle {
    return this.cursorStyle ?? this.cursor.shape;
  }

  /** Keeps ghostty-web's own cursor options in step with the shape drawn. */
  private applyCursor() {
    const terminal = this.terminal;
    if (!terminal) return;
    terminal.options.cursorStyle = ghosttyCursorShape(this.shownCursor());
    terminal.options.cursorBlink = this.cursor.blink;
  }

  /**
   * The cursor as ghostty draws it: a bar, underline or hollow block of `cursorThickness`, or a
   * block with the character under it drawn in the background color.
   */
  private drawCursor(renderer: CanvasRenderer, x: number, y: number) {
    if (this.lastCursor?.col !== x || this.lastCursor.row !== y) {
      this.lastCursor = { col: x, row: y };
      this.events().onCursorMove?.(this.lastCursor);
    }
    const { ctx } = renderer;
    const metrics = renderer.getMetrics();
    const left = x * metrics.width;
    const top = y * metrics.height;
    const color = renderer.theme.cursor ?? this.theme.foreground ?? DEFAULT_FOREGROUND;
    const rect = cursorRects(this.shownCursor(), metrics, this.cursorThickness);
    if (rect.kind === 'outline') {
      ctx.strokeStyle = color;
      ctx.lineWidth = rect.line;
      ctx.strokeRect(left + rect.x, top + rect.y, rect.width, rect.height);
      return;
    }
    ctx.fillStyle = color;
    ctx.fillRect(left + rect.x, top + rect.y, rect.width, rect.height);
    if (this.shownCursor() !== 'block') return;
    const cell = renderer.currentBuffer?.getLine(y)?.[x];
    if (!cell || cell.codepoint <= 32) return;
    const text =
      cell.grapheme_len > 0 && renderer.currentBuffer?.getGraphemeString
        ? renderer.currentBuffer.getGraphemeString(y, x)
        : String.fromCodePoint(cell.codepoint);
    ctx.font = `${renderer.fontSize}px ${renderer.fontFamily}`;
    ctx.fillStyle = this.theme.background ?? DEFAULT_BACKGROUND;
    ctx.fillText(text, left, top + metrics.baseline);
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
    // The client size is rounded to whole pixels: allow half a pixel, so a host sized to whole
    // cells at fractional pixels holds exactly that grid.
    const cols = Math.max(MIN_GRID, Math.floor((width + 0.5) / cellWidth));
    const rows = Math.max(MIN_GRID, Math.floor((height + 0.5) / cellHeight));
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

  /**
   * Starts loading every face `fontFamily` names, fallbacks included: a canvas draws with whatever
   * has loaded, and `fontsLoaded` redraws once the rest arrives.
   */
  private loadFonts() {
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (!fonts?.load) return;
    for (const family of fontFamilies(this.fontFamily))
      fonts.load(`${this.fontSize}px ${family}`).catch(() => {});
  }

  private readonly fontsLoaded = () => {
    const terminal = this.terminal;
    if (!terminal?.renderer) return;
    // A web font that finished loading changes the cell size measured before it.
    this.remeasure();
    this.fit();
  };
}

/** The shape ghostty-web knows for a cursor style, which has no hollow block. */
function ghosttyCursorShape(style: TerminalCursorStyle): TerminalCursorShape {
  return style === 'block_hollow' ? 'block' : style;
}

function validCell(cell: TerminalCell | undefined) {
  return cell && cell.width > 0 && cell.height > 0 ? cell : undefined;
}

function validThickness(thickness: number | undefined) {
  return thickness !== undefined && Number.isFinite(thickness) && thickness > 0
    ? thickness
    : undefined;
}
