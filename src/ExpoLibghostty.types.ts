import type { Ref } from 'react';
import type { ViewProps } from 'react-native';

export type TerminalInputEvent = {
  /** Base64-encoded bytes typed by the user; forward to the PTY. */
  data: string;
  /** The same bytes decoded as UTF-8, for string-based wires. */
  text: string;
};

export type TerminalResizeEvent = {
  /** New grid size in cells. */
  cols: number;
  rows: number;
  /**
   * Size of one cell in density-independent units (points on iOS, dp on
   * Android). With `cols`/`rows` and the view's layout size, a host can size
   * the view to fit a given grid exactly.
   */
  cellWidth: number;
  cellHeight: number;
};

export type TerminalTitleEvent = {
  /** Title set by the running program via OSC 0/2. */
  title: string;
};

export type TerminalCursorEvent = {
  /** The cursor's cell, counted from 0 at the top left of the visible grid. */
  col: number;
  row: number;
};

export type TerminalDirectoryEvent = {
  /**
   * Working directory reported via OSC 7 / OSC 9;9 / OSC 1337 CurrentDir,
   * passed through as sent — OSC 7 delivers a `file://` URI, the others a
   * bare path.
   */
  path: string;
};

export type TerminalViewRef = {
  /** Feed base64-encoded PTY output into the terminal grid. */
  write(base64: string): Promise<void>;
  /** Feed raw PTY output into the terminal grid. A chunk may end inside a character. */
  writeBytes(bytes: Uint8Array): Promise<void>;
  /** Feed PTY output as UTF-8 text, for string-based wires. */
  writeText(text: string): Promise<void>;
  /** Consume a native PTY chunk from the app cache (Android). */
  writeFile?(name: string): Promise<void>;
  /** Fetch a terminal VT snapshot natively without sending VT bytes over the JS bridge (iOS and Android). */
  fetchSnapshot?(
    url: string,
    key: string | undefined,
    terminal: string
  ): Promise<{
    revision: number;
    cols: number;
    rows: number;
    title: string;
    workspace: string;
    cwd: string;
  }>;
  /** Redraw the native snapshot fetched for the given revision (iOS and Android). */
  showSnapshot?(revision: number): Promise<void>;
  /** Mark the underlying PTY as exited. */
  finish(exitCode: number): Promise<void>;
  /**
   * Give the terminal keyboard focus, as a tap on it would (Android also shows the soft
   * keyboard). Does nothing for a `readOnly` terminal.
   */
  focus(): Promise<void>;
};

/**
 * The cursor's shape, as ghostty's `cursor-style` names it. `block_hollow` is the outline ghostty
 * draws for an unfocused terminal.
 */
export type TerminalCursorStyle = 'block' | 'block_hollow' | 'bar' | 'underline';

/**
 * A cell size to draw with instead of the one measured from the font, in density-independent
 * units (dp on Android, CSS pixels on the web). Each is drawn at whole device pixels.
 */
export type TerminalCell = {
  width: number;
  height: number;
  /**
   * Distance from the top of a cell to the text baseline. By default the font's ascent, with any
   * height the font does not fill shared above and below.
   */
  baseline?: number;
};

export type TerminalTheme = {
  /**
   * Colors accept ghostty config syntax: 3/6-digit hex (with or without a
   * leading `#`) or X11 color names. Invalid values are ignored with a
   * native warning, matching ghostty's handling of bad config values.
   */
  background?: string;
  foreground?: string;
  cursorColor?: string;
  /** When unset, selected cells render with the classic fg/bg swap. */
  selectionBackground?: string;
  selectionForeground?: string;
  /**
   * Palette overrides by index (0–255) on top of ghostty's default
   * 256-color palette — pass the first 16 entries to retheme the ANSI
   * colors. Sparse entries (undefined/null) keep the default.
   */
  palette?: (string | null)[];
};

/**
 * Standard view props (`style`, `onLayout`, `testID`, accessibility props…)
 * reach the native view.
 */
export type TerminalViewProps = Omit<ViewProps, 'children'> & {
  /**
   * Base font size in density-independent units (default 14, clamped to
   * 4–64); pinch-to-zoom steps from this value. Android applies changes
   * live (the grid reflows in place); on iOS a change after mount rebuilds
   * the terminal surface, resetting the grid — set it before mounting.
   */
  fontSize?: number;
  /**
   * The font cells are drawn with. On the web, a CSS `font-family` list: the view loads the listed
   * faces (declared with `@font-face` or the `FontFace` API) and draws glyphs the first lacks from
   * the next. On Android, the first family in the list, resolved as React Native's `Text` resolves
   * `fontFamily` (fonts in `assets/fonts/`, or registered with `ReactFontManager`, as expo-font
   * does); the bundled Symbols Nerd Font and the system fonts draw what it lacks. iOS ignores it.
   */
  fontFamily?: string;
  /**
   * Draws every cell this size instead of measuring the font, so a host can match a grid drawn
   * elsewhere. The grid still fits the view: size the view to `cols × width` by `rows × height`
   * for exactly that grid. iOS ignores it.
   */
  cell?: TerminalCell;
  /**
   * How opaque cells with the default background are, from 0 (clear) to 1 (the default), as
   * ghostty's `background-opacity`: whatever is behind the view shows through them, while text,
   * cells with their own background color and the cursor stay opaque. iOS ignores it.
   */
  backgroundOpacity?: number;
  /**
   * The cursor's shape. When set it overrides the shape programs ask for (DECSCUSR); when unset,
   * the program's shape is drawn (a block by default). iOS ignores it.
   */
  cursorStyle?: TerminalCursorStyle;
  /**
   * Width of a bar cursor, height of an underline cursor and the outline of a hollow block, in
   * density-independent units, as ghostty's `adjust-cursor-thickness` sets it. iOS ignores it.
   */
  cursorThickness?: number;
  /**
   * Theme colors. Android applies them per view; on iOS the theme is
   * app-wide (all terminal views share the controller's config). Omit or
   * pass undefined fields to keep ghostty's defaults.
   */
  theme?: TerminalTheme;
  /**
   * Display-only terminal (default false): it never takes focus or shows
   * the keyboard, emits no `onInput`, and passes touches through to the
   * views behind it — put it in a ScrollView to pan a grid larger than the
   * screen.
   */
  readOnly?: boolean;
  /** User keyboard/IME input to forward to the PTY. */
  onInput?: (event: { nativeEvent: TerminalInputEvent }) => void;
  /** Grid resized (layout, rotation, font change); forward to the PTY. */
  onResize?: (event: { nativeEvent: TerminalResizeEvent }) => void;
  /** BEL received (0x07). */
  onBell?: (event: { nativeEvent: object }) => void;
  /** Terminal title changed via OSC 0/2. */
  onTitleChange?: (event: { nativeEvent: TerminalTitleEvent }) => void;
  /**
   * Working directory changed via OSC 7/9/1337. Android only for now: the
   * upstream iOS in-memory surface does not emit pwd actions.
   */
  onDirectoryChange?: (event: { nativeEvent: TerminalDirectoryEvent }) => void;
  /**
   * The cursor moved to another cell, reported after the frame that draws it there, so a host can
   * place something over it. Android and the web only.
   */
  onCursorMove?: (event: { nativeEvent: TerminalCursorEvent }) => void;
  ref?: Ref<TerminalViewRef>;
};
