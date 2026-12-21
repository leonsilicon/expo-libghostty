import ExpoModulesCore
import GhosttyTerminal

// Ghostty-backed terminal view. The JS side owns transport and session
// lifecycle; this view only renders bytes pushed via `write` and reports
// user input / grid resizes back through events.
class ExpoLibghosttyView: ExpoView {
  private let terminalView = TerminalView(frame: .zero)
  private var session: InMemoryTerminalSession?

  /// Base font size in points (nil → ghostty's default, 14). Changing it on a
  /// mounted view rebuilds the surface, which resets the grid — set it before
  /// mounting. Pinch-to-zoom steps from this value.
  var fontSize: Float? {
    didSet {
      guard fontSize != oldValue, let session else { return }
      terminalView.configuration = TerminalSurfaceOptions(
        backend: .inMemory(session),
        fontSize: fontSize
      )
    }
  }

  /// Display-only mode: the terminal never takes focus or shows the keyboard,
  /// and touches fall through to the views behind it (a parent scroll view).
  var readOnly = false {
    didSet {
      guard readOnly != oldValue else { return }
      terminalView.isUserInteractionEnabled = !readOnly
      terminalView.accessibilityTraits = readOnly ? [.staticText] : [.allowsDirectInteraction]
      if readOnly, terminalView.isFirstResponder {
        terminalView.resignFirstResponder()
      }
    }
  }

  /// Theme colors, applied through the shared controller's ghostty config —
  /// on iOS the theme is app-wide (every terminal view of the controller),
  /// unlike Android's per-view application. Colors accept ghostty config
  /// syntax; nil clears back to the defaults.
  func applyTheme(_ theme: TerminalThemeRecord?) {
    var config = TerminalConfiguration()
    if let theme {
      if let value = theme.background { config = config.background(value) }
      if let value = theme.foreground { config = config.foreground(value) }
      if let value = theme.cursorColor { config = config.cursorColor(value) }
      if let value = theme.selectionBackground { config = config.selectionBackground(value) }
      if let value = theme.selectionForeground { config = config.selectionForeground(value) }
      if let palette = theme.palette {
        for (index, color) in palette.enumerated() where index < 256 {
          if let color { config = config.palette(index, color: color) }
        }
      }
    }
    _ = TerminalController.shared.setTheme(TerminalTheme(light: config, dark: config))
  }

  let onInput = EventDispatcher()
  let onResize = EventDispatcher()
  let onBell = EventDispatcher()
  let onTitleChange = EventDispatcher()
  let onDirectoryChange = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true

    let session = InMemoryTerminalSession(
      write: { [weak self] data in
        self?.onInput([
          "data": data.base64EncodedString(),
          "text": String(decoding: data, as: UTF8.self),
        ])
      },
      resize: { [weak self] viewport in
        // The session reports from the surface's thread; the display scale
        // that turns cell pixels into points is read on the main thread.
        DispatchQueue.main.async {
          guard let self else { return }
          let scale = max(self.traitCollection.displayScale, 1)
          self.onResize([
            "cols": viewport.columns,
            "rows": viewport.rows,
            "cellWidth": Double(viewport.cellWidthPixels) / scale,
            "cellHeight": Double(viewport.cellHeightPixels) / scale,
          ])
        }
      }
    )
    self.session = session
    // Without a controller the coordinator never builds a surface
    // ("surface rebuild skipped: missing controller").
    terminalView.controller = TerminalController.shared
    terminalView.configuration = TerminalSurfaceOptions(backend: .inMemory(session))
    terminalView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    // VoiceOver: one focusable element; direct interaction keeps touches
    // (taps, selection) flowing to the terminal instead of being swallowed.
    terminalView.isAccessibilityElement = true
    terminalView.accessibilityLabel = "Terminal"
    terminalView.accessibilityTraits = [.allowsDirectInteraction]
    terminalView.delegate = self
    addSubview(terminalView)
  }

  private var snapshot: TerminalSnapshot?
  private var snapshotRevision = 0
  private var snapshotRequest = 0

  @MainActor
  func fetchSnapshot(url: String, key: String?, terminal: String) async throws -> [String: Any] {
    snapshotRequest += 1
    let request = snapshotRequest
    let loaded = try await TerminalSnapshot.load(url: url, key: key, terminal: terminal)
    guard request == snapshotRequest else { throw CancellationError() }
    snapshot = loaded
    snapshotRevision += 1
    return loaded.metadata.merging(["revision": snapshotRevision]) { _, new in new }
  }

  func showSnapshot(revision: Int) {
    if revision == snapshotRevision, let snapshot { write(snapshot.redraw) }
  }

  /// Feed PTY output (terminal.output on the wire) into the grid.
  func write(_ data: Data) {
    session?.receive(data)
  }

  /// Feed PTY output as UTF-8 text, for string-based wires.
  func write(_ text: String) {
    session?.receive(text)
  }

  /// Mark the underlying PTY as exited (terminal.exit on the wire).
  func finish(exitCode: UInt32) {
    session?.finish(exitCode: exitCode, runtimeMilliseconds: 0)
  }

  /// Takes keyboard focus, as a tap does; a read-only terminal never takes it.
  func focus() {
    guard !readOnly else { return }
    _ = terminalView.becomeFirstResponder()
  }
}

// Terminal effects (OSC escapes) surfaced as component events.
extension ExpoLibghosttyView: TerminalSurfaceBellDelegate, TerminalSurfaceTitleDelegate,
  TerminalSurfacePwdDelegate {
  func terminalDidRingBell() {
    onBell([:])
  }

  func terminalDidChangeTitle(_ title: String) {
    onTitleChange(["title": title])
  }

  func terminalDidChangeWorkingDirectory(_ path: String) {
    onDirectoryChange(["path": path])
  }
}
