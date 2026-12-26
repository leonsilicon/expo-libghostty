# Changelog

## 0.15.0 — 2026-12-27

### 🎉 New features

- `ref.writeBytes(bytes)` (iOS, Android and web): feed raw PTY output into the
  terminal grid as a `Uint8Array`, without encoding it as base64. A chunk may
  end inside a character.

## 0.14.1 — 2026-12-25

### 🐛 Bug fixes

- Web: a new terminal no longer shows text of a terminal closed before it. All
  views shared one WebAssembly memory, and ghostty takes a new page's memory to
  be zeroed, which freed WebAssembly memory is not. Each terminal now has an
  instance, and so a memory, of its own. The file `setTerminalWasmUrl` names is
  still fetched and compiled once; ghostty-web's embedded copy is compiled for
  every terminal.
- Web: a theme or background opacity change keeps the old terminal up until its
  replacement is ready.

## 0.14.0 — 2026-12-25

### 💡 Others

- iOS vendor bump: libghostty-spm 2.2.2026120701 → 2.2.2026122402
  (XCFramework from ghostty `5123a918e0fc`, which includes everything in
  libghostty-vt `vt-1.1.0`; vendored Swift sources updated, with no API
  changes). Android stays on `vt-1.1.0`, the latest libghostty-vt release.

## 0.13.0 — 2026-12-20

### 🎉 New features

- `ref.writeFile(name)` (Android): read a single PTY chunk (`pty-*.vt`, up to
  256 KiB) from `cacheDir/terminal-output`, feed it into the terminal grid,
  and delete the file.
- `ref.fetchSnapshot(url, key, terminal)` and `ref.showSnapshot(revision)`
  (iOS and Android): fetch a terminal's VT snapshot natively (without
  following redirects or crossing the JavaScript bridge), return its
  metadata and revision, and redraw the stored snapshot matching that
  revision.
- `TerminalView`'s imperative queue now preserves return values for queued
  ref methods.

## 0.12.0 — 2026-12-10

### 🐛 Bug fixes

- Android: `libghostty-vt.a` no longer replaces the host library's `calloc`
  and `free`. Built with `-Dsimd=false`, ghostty linked no libc and exported
  weak stand-ins for them (`calloc` returned null); a shared library linking
  the archive bound its own `calloc` calls to them, so an app that allocated
  through `calloc` in that library (such as Rust code) aborted at launch.
  The archive is now built with SIMD on, which links libc, and Zig's bundled
  `memcpy`/`memset`/`memmove` are made local, so every libc call resolves to
  bionic. `build-android-libs.yml` fails if an archive defines any libc
  allocator or memory function. The archive needs no libc++.

### 💡 Others

- Vendor bumps: libghostty-vt `vt-1.0.2` → `vt-1.1.0` (Android; the C API
  changes are additions, so the JNI shim is unchanged) and libghostty-spm
  2.2.2026113001 → 2.2.2026120701 (iOS; XCFramework from ghostty
  `e92100b9874c`, vendored Swift sources unchanged).

## 0.11.1

- The fork is available on npm as `@leonsilicon/expo-libghostty`.
- Use Expo Modules 2.0 registration on iOS while preserving the terminal
  view's props, events, and ref methods. Requires Expo 58.0.21 or newer.

## 0.11.0 — 2026-12-01

### 🎉 New features

- Styling props, so a host can draw a terminal the way another renderer
  draws it (Android and the web; iOS ignores them): `fontFamily` (a CSS
  `font-family` list on the web, whose faces the view loads; the first
  family, resolved as React Native's `Text` resolves it, on Android),
  `cell` (a fixed cell size and baseline instead of the font's, at whole
  device pixels), `backgroundOpacity` (ghostty's `background-opacity`:
  default-background cells let what is behind the view show through),
  `cursorStyle` (`block`, `block_hollow`, `bar` or `underline`, over the
  program's DECSCUSR shape) and `cursorThickness` (ghostty's
  `adjust-cursor-thickness`).
- `onCursorMove` reports the cursor's cell after each frame that moves it,
  on Android and the web.
- `ref.focus()` gives the terminal keyboard focus, as a tap would, on every
  platform.

### 🐛 Bug fixes

- A block cursor no longer hides the character under it: Android and the
  web draw it in the background color, as ghostty does (Android drew a
  translucent block over it; the web drew an opaque one).
- The web view fits a view sized to whole cells at fractional CSS pixels
  exactly: it allows for `clientWidth` rounding the view's size.
- Android's hollow block cursor stays inside its cell.

## 0.10.0 — 2026-12-01

### 🎉 New features

- Web support: `TerminalView` renders with
  [ghostty-web](https://github.com/coder/ghostty-web) 0.4 (libghostty-vt in
  WebAssembly on a 2D canvas) under React Native Web, behind the same props
  and ref. The grid fits the view in whole cells and `onResize` reports the
  cell size in CSS pixels; `fontSize` applies live; `theme` applies per view
  (ANSI palette 0–15 only, and a change redraws the last 1 MiB of output in
  a new grid); `readOnly` makes the terminal inert and lets pointer events
  through to the views behind; imperative calls queue until the first grid
  size, as on native. ghostty-web does not report bells, titles, working
  directories or DECSCUSR cursor shapes, so the view reads them from the
  output itself (`onBell`, `onTitleChange`, `onDirectoryChange`). No
  pinch-to-zoom or accessory bar on the web.
- `setTerminalWasmUrl(url)` points the web view at a served
  `ghostty-vt.wasm` (for a Content Security Policy that blocks `data:`
  fetches); by default it loads the copy embedded in ghostty-web. Native
  platforms ignore it.
- `ghostty-web` is a dependency; native bundles never import it.

### 🐛 Bug fixes

- Android: the bundled Symbols Nerd Font Mono ships as the asset
  `expo-libghostty/SymbolsNerdFontMono-Regular.ttf` (the postinstall script
  moves it to `android/vendor/assets/expo-libghostty/`). As
  `SymbolsNerdFontMono-Regular.ttf` at the asset root it silently replaced an
  app's own asset of that name, such as a newer copy of the same font.

### 💡 Others

- vitest covers the web view (with ghostty-web stubbed) and the escape
  scanner behind its terminal events.

## 0.9.0 — 2026-11-30

### 🛠 Breaking changes

- Expo SDK 58 / React Native 0.88 (devDependencies and the example app).
- iOS: the vendored `MSDisplayLink` pod is now `DisplayLink` (upstream
  renamed it at 3.0); Podfile.lock entries change accordingly.

### 🎉 New features

- `readOnly` prop on both platforms for display-only terminals: no focus,
  keyboard, accessory bar or `onInput`, and touches pass through to the
  parent so a `ScrollView` can pan a grid larger than the screen.
- `onResize` also reports `cellWidth` / `cellHeight` in points (iOS) or dp
  (Android), so a host can size the view to fit a given grid.
- `TerminalViewProps` accepts the standard `ViewProps` (`onLayout`, `testID`,
  accessibility props…), which already reached the native view.
- Terminal effect events: `onBell` (BEL) and `onTitleChange` (OSC 0/2) on
  both platforms, plus `onDirectoryChange` (OSC 7/9/1337, value passed
  through as sent) on Android — the upstream iOS in-memory surface does not
  emit pwd actions yet. iOS routes the surface delegate; Android registers
  libghostty-vt effect callbacks and drains them after each write.
- Baseline screen-reader support. Android: the terminal announces as
  "Terminal" (overridable via `accessibilityLabel`), accessory keys expose
  names ("Escape", "Control", …) with a button role, sticky modifiers report
  their armed/locked state (API 30+), and decorative dividers are skipped.
  iOS: the terminal surface is a VoiceOver element with direct interaction,
  matching the upstream accessory bar's existing labels.

### 🐛 Bug fixes

- Android: clearing a `theme` (or passing an invalid foreground/background)
  now restores the default black/white instead of leaving the last themed
  colors on screen; libghostty-vt has no built-in default to fall back to.

### 💡 Others

- iOS vendor bump: libghostty-spm 1.3.1 → 2.2.2026113001 (GhosttyKit from
  ghostty 4344d66ff2b8) and DisplayLink 2.1.0 → 3.0.1. The vendored pods
  build in Swift 6 mode with upstream's upcoming features, GhosttyTerminal
  ships its resources as `GhosttyTerminal.bundle` through a CocoaPods
  `Bundle.module` shim, and its privacy manifest declares file-timestamp
  access (C617.1) for the new file staging. `sync-vendor.sh` now pins the
  XCFramework url + checksum from the tag's `Package.swift`.
- Releases are GitHub release tarballs (`release.yml`) instead of npm.
- The vendor watch follows libghostty-spm's semver releases, DisplayLink's
  tags and libghostty-vt's `vt-*` releases (`vendor-manifest.json` pins the
  tag), instead of counting commits behind ghostty's main branch.
- Android vendor bump: libghostty-vt from ghostty `b0947378349e` (pre-1.0
  C API) to the `vt-1.0.2` release (stable libghostty-vt 1.0 C API), built
  with Zig 0.17.1 + NDK r27. The JNI shim is ported to the 1.0 API; the
  Kotlin-facing JNI contract and snapshot format are unchanged. Upstream's
  paste-safety check now also treats a bare carriage return as unsafe, so
  such pastes ask for confirmation like newlines do.
- First automated test suites: vitest covers the TerminalView imperative
  queue (the 0.8.1 mount-race contract), and JUnit covers the Android
  snapshot wire format, cell color resolution, and the sticky-modifier state
  machine (extracted into `SnapshotFormat.kt` / `StickyModifier.kt`). Both
  run in CI.
- iOS vendor bump: libghostty-spm 1.2.11 → 1.3.1 (GhosttyKit rebuilt from a
  newer ghostty, scroll-remainder fix; `TerminalSurfaceOptions` gains an
  additive `envVars` option for exec backends — unused by this module's
  in-memory backend).

## 0.8.1 — 2026-07-17

### 🐛 Bug fixes

- Imperative calls (`write`, `writeText`, `finish`) issued before the native
  view finished registering — e.g. `write()` in a mount effect — were
  rejected with "unable to find view" and silently dropped in release builds,
  where JS starts faster than the UI thread commits. `TerminalView` now
  queues such calls and flushes them, in order, once the view reports its
  first grid size.

### 💡 Others

- Every pod now ships a `PrivacyInfo.xcprivacy` privacy manifest:
  GhosttyTerminal declares system-boot-time access (`ProcessInfo.systemUptime`
  for elapsed-time measurement, reason 35F9.1) and GhosttyKit declares
  file-timestamp access (`fstat`/`fstatat` referenced by the prebuilt
  libghostty binary, reason C617.1); ExpoLibghostty and MSDisplayLink declare
  no accessed APIs. Fixes App Store ITMS-91053 warnings for consumers.
- CI now builds the Android example as a minified release (exercising R8
  over the module) and builds the example for the iOS simulator on macOS.

## 0.8.0 — 2026-07-17

### 🎉 New features

- `theme` prop on both platforms: `background`, `foreground`, `cursorColor`,
  `selectionBackground`, `selectionForeground`, and `palette` overrides by
  index (0–255). Values use ghostty config syntax (hex or X11 names).
  Android sets the terminal's default colors through libghostty-vt (so OSC
  4/10/11/12 queries and resets stay truthful) per view; iOS applies the
  theme app-wide through the shared controller's config.
- Android: the keyboard accessory bar now mirrors the iOS input accessory
  bar — same default key set (esc/tab/ctrl/alt, arrows, shell symbols,
  paste) as circular buttons, and the same sticky-modifier cycle: tap arms
  Ctrl/Alt for the next key, a quick double tap locks them (with the bottom
  indicator) until tapped again.

## 0.7.0 — 2026-07-17

### 🎉 New features

- Android: pinch-to-zoom font size, mirroring iOS (every 0.1 of pinch scale
  steps ±1 dp, clamped to 4–64). The grid reflows in place — no output is
  lost — and the host sees a normal `onResize`.
- `fontSize` prop on both platforms: base font size in density-independent
  units (default 14). Android applies changes live; on iOS a change after
  mount rebuilds the terminal surface (grid resets), so set it before
  mounting.

## 0.6.0 — 2026-07-17

### 🎉 New features

- Android: keyboard accessory bar (Esc / Ctrl / Alt / Tab / arrows / nav)
  above the soft keyboard. Ctrl and Alt are sticky and compose the next key
  — from the bar, the IME, or a hardware keyboard — through ghostty's
  encoder. The view now pads itself above the IME in edge-to-edge windows,
  so the covered grid rows come back too.
- Android: inertial scrollback (fling), a fading scroll-position indicator,
  and a jump-to-bottom chip; typed input snaps back to the live view.
- Android: selection polish — long-press keeps extending the selection
  without lifting, drags show the system magnifier (API 28+), and the end
  handle accounts for wide (CJK) final cells.

### 💡 Others

- CI now compiles the Android module (and lints/builds the JS) on every
  push and pull request.
- Cleaned up `create-expo-module` scaffold leftovers: LICENSE attribution is
  now ArcBox, Inc., the podspec version is read from `package.json`, the
  unused jest and webpack scaffolding is gone, and the example app has
  terminal-themed icons instead of the Expo defaults.

## 0.5.0 — 2026-07-17

### 🎉 New features

- Android: touch selection and clipboard. Long-press selects the word under
  the finger (ghostty word-boundary semantics); draggable handles adjust the
  range; the floating action-mode toolbar offers Copy / Paste / Select all.
  Copy extracts text with ghostty's copy semantics (unwrap + trim); paste is
  encoded through ghostty (control-byte strip, bracketed paste when mode 2004
  is set) with a confirmation dialog for multi-line clipboard content.
  Selection follows scrollback via terminal-tracked references and clears on
  any typed input.

## 0.4.0 — 2026-07-17

### 🎉 New features

- Android: Nerd Font private-use glyphs (powerline, devicons, material, …)
  now render via a bundled Symbols Nerd Font Mono instead of tofu. The font
  ships in the vendor tarball and is exposed as an AAR asset; cells whose
  first codepoint is in U+E000–F8FF or U+F0000+ draw with it.
- Android: cursor blink. Follows the terminal's DECSCUSR-driven blink state
  (blinking by default), holds solid on input/output, pauses when the window
  is unfocused, and respects the system animations-off setting.

## 0.3.0 — 2026-07-16

### 🎉 New features

- Android support: libghostty-vt (ghostty's VT state machine) driven through a
  JNI shim with a Kotlin Canvas renderer — same JS contract as iOS
  (`onInput`/`onResize` events; `write`/`writeText`/`finish` methods). Covers
  colors, wide CJK cells, color emoji, bold/italic/underline/strikethrough,
  IME text input, hardware keys via ghostty's key encoder, and scrollback
  gestures. arm64-v8a + x86_64; prebuilt static libs are fetched
  checksum-pinned at install time (`scripts/download-android-libs.mjs`,
  built by CI from a pinned ghostty commit).
