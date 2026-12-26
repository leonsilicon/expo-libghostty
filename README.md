# expo-libghostty

[![CI](https://github.com/leonsilicon/expo-libghostty/actions/workflows/ci.yml/badge.svg)](https://github.com/leonsilicon/expo-libghostty/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
![platforms](https://img.shields.io/badge/platforms-iOS%2016.4%2B%20%7C%20Android%20%7C%20Web-4630EB)

> Fork of [arcboxlabs/expo-libghostty](https://github.com/arcboxlabs/expo-libghostty)
> kept current for Expo SDK 58: libghostty-spm 2.2, DisplayLink 3,
> libghostty-vt 1.0, plus a `readOnly` mode and cell metrics on resize for
> display-only terminals, and a web view.

Ghostty terminal view for Expo / React Native, powered by
[libghostty](https://ghostty.org) — on iOS via
[Lakr233/libghostty-spm](https://github.com/Lakr233/libghostty-spm), on
Android via [libghostty-vt](https://github.com/ghostty-org/ghostty) with a
Canvas renderer, and on the web via
[ghostty-web](https://github.com/coder/ghostty-web) (libghostty-vt compiled
to WebAssembly, drawn on a canvas).

- Real VT parsing from ghostty's core on every platform
- Theming (background/foreground/cursor/selection + 256-color palette) and
  font size, with pinch-to-zoom
- iOS: GPU (Metal) rendering, CJK IME, keyboard accessory bar with sticky
  modifiers, touch selection
- Android: libghostty-vt state machine + JNI, dirty-row Canvas rendering
  (system font fallback covers CJK/emoji; bundled Symbols Nerd Font covers
  private-use glyphs), IME text input, hardware keys via ghostty's key
  encoder, keyboard accessory bar with sticky modifiers, touch selection
  with clipboard, inertial scrollback with indicator, cursor blink
- Web (React Native Web): ghostty-web's canvas renderer, keyboard and IME
  input through ghostty's key encoder, mouse selection with clipboard,
  wheel scrollback
- Bring-your-own PTY: the view only renders bytes and reports input/resizes —
  transport and session lifecycle stay on your side

**Platforms:** iOS 16.4+, Android (arm64-v8a / x86_64; Expo SDK 58), and the
web through React Native Web.

The iOS module uses Expo Modules 2.0 registration and registers `TerminalView`
through the native view DSL. The package requires Expo 58.0.21 or newer.

## Install

```sh
npm install @leonsilicon/expo-libghostty
```

The prebuilt `GhosttyKit.xcframework` (~50 MB, iOS) and Android
`libghostty-vt` static libraries are downloaded checksum-pinned by a
`postinstall` script. Bun runs it only for packages listed in
`trustedDependencies` (add `"@leonsilicon/expo-libghostty"`), and pnpm blocks dependency
build scripts by default — allow it in `pnpm-workspace.yaml`:

```yaml
allowBuilds:
  '@leonsilicon/expo-libghostty': true
```

## Usage

`write` and `onInput` carry bytes as base64 strings; `writeBytes` takes a `Uint8Array`.

```tsx
import { TerminalView, type TerminalViewRef } from '@leonsilicon/expo-libghostty';
import { useRef } from 'react';

export function Terminal({ pty }) {
  const terminal = useRef<TerminalViewRef>(null);

  // PTY output -> grid: terminal.current?.writeBytes(chunk), or write(base64Chunk)
  // PTY exited -> terminal.current?.finish(exitCode)

  return (
    <TerminalView
      ref={terminal}
      style={{ flex: 1 }}
      onInput={({ nativeEvent }) => pty.write(nativeEvent.data)}
      onResize={({ nativeEvent }) => pty.resize(nativeEvent.cols, nativeEvent.rows)}
    />
  );
}
```

`example/` contains a runnable local-echo demo (`pnpm --dir example ios` /
`pnpm --dir example android`).

### API

| `<TerminalView>` prop | Description                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `fontSize`            | Base font size in density-independent units (default 14, clamped 4–64); pinch-to-zoom steps from it. Android and the web apply changes live (the grid reflows); iOS rebuilds the surface on change, resetting the grid — set it before mounting. |
| `fontFamily`          | The cell font. On the web, a CSS `font-family` list; the view loads each listed face (declared with `@font-face` or `FontFace`) and redraws once they arrive, and the browser draws glyphs the first lacks with the next. On Android, the first family, resolved as React Native's `Text` resolves `fontFamily` (`assets/fonts/`, or `ReactFontManager.addCustomFont` as expo-font does); the bundled Symbols Nerd Font and system fonts cover what it lacks. iOS ignores it. |
| `cell`                | `{ width, height, baseline? }` in dp (CSS pixels on the web): draws every cell this size, at whole device pixels, instead of measuring the font; `baseline` (from the cell's top) defaults to the font's, centered in any extra height. The grid still fits the view, so size the view to `cols × width` by `rows × height` for exactly that grid. iOS ignores it. |
| `backgroundOpacity`   | Opacity of cells with the default background, 0–1 (default 1), as ghostty's `background-opacity`: what is behind the view shows through them, while text, cells with their own background and the cursor stay opaque. iOS ignores it. |
| `cursorStyle`         | `block`, `block_hollow`, `bar` or `underline`: overrides the shape programs ask for (DECSCUSR). Unset, the program's shape is drawn (a block by default). `block_hollow` is the outline ghostty draws for an unfocused terminal. iOS ignores it. |
| `cursorThickness`     | Width of a bar cursor, height of an underline and outline of a hollow block, in dp, as ghostty's `adjust-cursor-thickness`. Defaults: 2 dp on Android; 15% of the cell (at least 2 px) for bars and underlines and 1 px for hollow blocks on the web. iOS ignores it. |
| `readOnly`            | Display-only terminal (default `false`): never takes focus or shows the keyboard, emits no `onInput`, and passes touches through to the views behind it — wrap it in a `ScrollView` to pan a grid larger than the screen. |
| `theme`               | Terminal colors: `background`, `foreground`, `cursorColor`, `selectionBackground`, `selectionForeground`, and `palette` (overrides by index, 0–255; 0–15 on the web). Values use ghostty config syntax (hex or X11 names); invalid values are ignored with a warning. Android and the web apply the theme per view; on iOS it is app-wide. |
| `onInput`             | User keyboard/IME input to forward to the PTY. `nativeEvent.data` is base64 bytes; `nativeEvent.text` is the same decoded as UTF-8. |
| `onResize`            | Grid resized (layout, rotation, font change). Forward `nativeEvent.cols` / `nativeEvent.rows` to the PTY. `nativeEvent.cellWidth` / `cellHeight` give one cell's size in points (iOS), dp (Android) or CSS pixels (web), so a host can size the view to fit a given grid. |
| `onBell`              | BEL received (0x07).                                                                                                                |
| `onTitleChange`       | Title set via OSC 0/2; `nativeEvent.title`.                                                                                          |
| `onDirectoryChange`   | Working directory reported via OSC 7/9/1337; `nativeEvent.path` is passed through as sent (OSC 7 is a `file://` URI). Android and web only for now — the upstream iOS in-memory surface does not emit pwd actions. |
| `onCursorMove`        | The cursor moved to another cell; `nativeEvent.col` and `nativeEvent.row` count from 0 at the top left of the visible grid. Reported after the frame that draws it there, so a host can place something over it. Android and web only. |
| `ref`                 | Imperative handle (`TerminalViewRef`), methods below.                                                                               |

| Ref method         | Description                                            |
| ------------------ | ------------------------------------------------------ |
| `write(base64)`                          | Feed base64-encoded PTY output into the terminal grid. |
| `writeBytes(bytes)`                      | Feed raw PTY output (a `Uint8Array`) into the terminal grid, without base64. A chunk may end inside a character. |
| `writeText(text)`                        | Feed PTY output as UTF-8 text, for string-based wires. |
| `writeFile(name)`                        | Android only: read a cached PTY chunk (`pty-*.vt`, up to 256 KiB) from `cacheDir/terminal-output`, feed it into the terminal grid, and delete the file. |
| `fetchSnapshot(url, key, terminal)`      | iOS and Android: fetch a terminal's VT snapshot from `url` (with optional Bearer `key`, no redirects) in native code, keep the VT payload off the JS bridge, and resolve `{ revision, cols, rows, title, workspace, cwd }`. |
| `showSnapshot(revision)`                 | iOS and Android: redraw the native snapshot stored for `revision`. |
| `finish(exitCode)`                       | Mark the underlying PTY as exited.                     |
| `focus()`                                | Give the terminal keyboard focus, as a tap would (Android also shows the soft keyboard). Does nothing for a `readOnly` terminal. |

| Function                  | Description |
| ------------------------- | ----------- |
| `setTerminalWasmUrl(url)` | Web only: where to load ghostty-web's `ghostty-vt.wasm` from (a URL `fetch` accepts; relative URLs resolve against the document). Call it before the first view mounts. By default the view loads the copy ghostty-web embeds in its JavaScript as a `data:` URL; serve the file yourself (copy `node_modules/ghostty-web/ghostty-vt.wasm` into your public folder) when a Content Security Policy blocks `data:` fetches, to let the browser cache it, or to compile it once rather than for every terminal. Native platforms ignore it. |

### Platform parity

The JS contract is identical on every platform; behavior differs where the
platforms do:

| Behavior                          | iOS (GhosttyKit)         | Android (libghostty-vt + Canvas)              | Web (ghostty-web)                          |
| --------------------------------- | ------------------------ | --------------------------------------------- | ------------------------------------------ |
| Rendering                         | Metal                    | Canvas/Skia, dirty-row bitmap patching         | 2D canvas, dirty rows each animation frame  |
| Font                              | bundled font stack       | system monospace (Minikin fallback for CJK/emoji), or `fontFamily` | the browser's monospace stack (`ui-monospace`, SF Mono, Menlo, …), or `fontFamily` |
| `cell`, `backgroundOpacity`, `cursorStyle`, `cursorThickness`, `onCursorMove` | ❌ | ✅ | ✅ |
| Block cursor                      | ✅ (ghostty)              | ✅ the character under it in the background color | ✅ the character under it in the background color |
| Nerd Font private-use glyphs      | bundled font stack       | bundled Symbols Nerd Font Mono                 | ❌ unless the page provides a font          |
| IME text input                    | ✅                        | ✅ (commitText; sticky Ctrl/Alt compose chords) | ✅ (composition events)                     |
| Keyboard accessory bar            | ✅ sticky modifiers       | ✅ Esc/Ctrl/Alt/Tab/arrows/nav, sticky Ctrl/Alt | ❌ (hardware keyboard)                      |
| Hardware keys (DECCKM/kitty)      | ✅                        | ✅ via `ghostty_key_encoder`                    | ✅ via ghostty's key encoder                |
| Touch selection + clipboard       | ✅                        | ✅ long-press word, drag handles, magnifier, floating Copy/Paste/Select all; bracketed paste with unsafe-paste confirm | mouse selection, copy on select, bracketed paste |
| Scrollback                        | ✅                        | ✅ inertial fling, fading indicator, jump-to-bottom chip | ✅ wheel, fading scrollbar             |
| Cursor blink (DECSCUSR)           | ✅                        | ✅ (holds solid on I/O, honors animations-off)  | ✅ shapes and blink (read from the output by the view) |
| Pinch-to-zoom font size           | ✅                        | ✅ (same 0.1-scale → ±1 steps, 4–64 bounds)     | ❌ (`fontSize` only)                        |
| Theme colors (`theme` prop)       | ✅ app-wide (controller config) | ✅ per view (terminal default colors)     | ✅ per view, ANSI 0–15 only; a change redraws the last 1 MiB of output in a new grid |
| Terminal events (bell/title)      | ✅ (surface delegate)     | ✅ (vt effect callbacks)                        | ✅ (read from the output by the view)       |
| `onDirectoryChange` (OSC 7/9/1337)| ❌ (surface emits no pwd actions) | ✅                                      | ✅                                          |

On the web, `readOnly` makes the terminal inert (out of the focus order and
the accessibility tree) and gives the view `pointerEvents: 'none'`, so wheel
and pointer events reach a `ScrollView` behind it. ghostty-web 0.4 parses
DECSCUSR, OSC 0/2/7 and BEL but does not report them, so the web view scans
the output for them itself.

## Vendoring

Expo autolinking cannot consume Swift packages, so the pure-Swift layers of
libghostty-spm (`GhosttyKit`, `GhosttyTerminal`) and `DisplayLink` are
vendored under `ios/vendor/` as CocoaPods mirroring the upstream SPM products
(all MIT, licenses included), built in Swift 6 mode with the upcoming
features upstream enables. GhosttyTerminal's resources (localized menu
strings, shell integration, terminfo) ship as a `GhosttyTerminal.bundle`;
`ios/shims/` supplies the `Bundle.module` accessor SwiftPM would generate.
`vendor-manifest.json` pins the upstream tags and the XCFramework checksum;
`pnpm sync-vendor` re-syncs both from the pinned tag's `Package.swift`. A daily
`vendor-watch` workflow compares every pin against upstream and keeps a
drift issue open while any is behind. Once React Native supports SPM
dependencies this layer disappears in favor of the upstream package.

On Android, `android/vendor/` holds per-ABI `libghostty-vt.a` static
libraries plus the matching C headers, cross-compiled from ghostty's
`vt-1.1.0` release tag (libghostty-vt 1.1, the stable C API; Zig 0.17.1 +
NDK r27, SIMD on) by the `build-android-libs.yml` workflow; `vendor-manifest.json`
pins the commit and the tarball checksum. The archives define no libc
allocator or memory functions (the workflow checks), so they link into any
shared library without replacing bionic's, and need no libc++ at runtime. A thin JNI shim
(`android/src/main/cpp/ghostty_jni.cpp`) exposes the terminal +
render-state loop to Kotlin, which paints the grid with Canvas/Skia
(`GhosttyTerminalView.kt`).

## Troubleshooting

**`pod install` fails on a missing `GhosttyKit.xcframework`, or the Android
build can't find `libghostty-vt.a`.** The `postinstall` script that fetches
them didn't run — pnpm blocks dependency build scripts unless
`@leonsilicon/expo-libghostty` is in `allowBuilds:` (see Install), and `--ignore-scripts`
skips it under any package manager. Fix the config and reinstall, or run
`node node_modules/@leonsilicon/expo-libghostty/scripts/download-xcframework.mjs` and
`…/download-android-libs.mjs` by hand.

**Install fails with `download failed: HTTP …` or `checksum mismatch`.**
The binaries come from GitHub release assets, so the install machine needs
access to `github.com` (and `objects.githubusercontent.com`). A checksum
mismatch means the download was corrupted or rewritten in transit
(intercepting proxy) — the script fails loudly rather than installing an
unverified binary. Both scripts skip the download when the files are already
present, so air-gapped setups can pre-seed `ios/vendor/Frameworks/` and
`android/vendor/{arm64-v8a,x86_64}/`.

**Android crashes with `UnsatisfiedLinkError`.** Only `arm64-v8a` and
`x86_64` ship (see Platforms); 32-bit ABIs are not supported.

**The terminal stays black in release builds (< 0.8.1).** `write()` issued
from a mount effect used to race native view registration and was silently
dropped. Fixed in 0.8.1, where imperative calls queue until the view reports
its first grid size — upgrade.

**iOS: the grid resets when `fontSize` changes after mount.** A font-size
change rebuilds the terminal surface on iOS; set it before mounting. Android
applies it live (the grid reflows in place).

**Contributing: the example iOS build dies with `Could not resolve package
dependencies`.** Expo SDK 58's `expo-modules-jsi` is a
`swift-tools-version: 6.2` package — building the example needs the
Xcode 26 toolchain (CI uses `macos-26`).

## License

MIT © [ArcBox, Inc.](./LICENSE) Vendored components (libghostty,
libghostty-spm, DisplayLink) are MIT-licensed by their respective authors;
their licenses ship alongside the vendored sources.
