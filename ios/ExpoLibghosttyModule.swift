import ExpoModulesCore

@ExpoModule("ExpoLibghostty")
public final class ExpoLibghosttyModule: Module {
  public func definition() -> ModuleDefinition {
    // SDK 58 registers native views and their ref methods through the view DSL.
    View(ExpoLibghosttyView.self) {
      Events("onInput", "onResize", "onBell", "onTitleChange", "onDirectoryChange")

      // Base font size in points (default 14). Changing it after mount
      // rebuilds the surface and resets the grid.
      Prop("fontSize") { (view: ExpoLibghosttyView, size: Float?) in
        view.fontSize = size
      }

      // Display-only: no focus, keyboard or input; touches reach the parent.
      Prop("readOnly") { (view: ExpoLibghosttyView, readOnly: Bool?) in
        view.readOnly = readOnly ?? false
      }

      // Theme colors (ghostty config syntax); nil clears to the defaults.
      // App-wide on iOS: applied through the shared controller's config.
      Prop("theme") { (view: ExpoLibghosttyView, theme: TerminalThemeRecord?) in
        view.applyTheme(theme)
      }

      // PTY output bytes (base64) → terminal grid.
      AsyncFunction("write") { (view: ExpoLibghosttyView, base64: String) in
        guard let data = Data(base64Encoded: base64) else {
          throw InvalidBase64Exception()
        }
        view.write(data)
      }.runOnQueue(.main)

      // PTY output bytes → terminal grid.
      AsyncFunction("writeBytes") { (view: ExpoLibghosttyView, bytes: Data) in
        view.write(bytes)
      }.runOnQueue(.main)

      // PTY output as UTF-8 text → terminal grid.
      AsyncFunction("writeText") { (view: ExpoLibghosttyView, text: String) in
        view.write(text)
      }.runOnQueue(.main)

      AsyncFunction("fetchSnapshot") { (view: ExpoLibghosttyView, url: String, key: String?, terminal: String, promise: Promise) in
        Task { @MainActor in
          do {
            try await promise.resolve(view.fetchSnapshot(url: url, key: key, terminal: terminal))
          } catch {
            promise.reject("ERR_TERMINAL_SNAPSHOT", error.localizedDescription)
          }
        }
      }.runOnQueue(.main)

      AsyncFunction("showSnapshot") { (view: ExpoLibghosttyView, revision: Int) in
        view.showSnapshot(revision: revision)
      }.runOnQueue(.main)

      // PTY exited.
      AsyncFunction("finish") { (view: ExpoLibghosttyView, exitCode: UInt32) in
        view.finish(exitCode: exitCode)
      }.runOnQueue(.main)

      // Keyboard focus, as a tap gives it.
      AsyncFunction("focus") { (view: ExpoLibghosttyView) in
        view.focus()
      }.runOnQueue(.main)
    }
  }
}

internal final class InvalidBase64Exception: Exception {
  override var reason: String {
    "expected base64-encoded terminal output"
  }
}

internal struct TerminalThemeRecord: Record {
  @Field var background: String?
  @Field var foreground: String?
  @Field var cursorColor: String?
  @Field var selectionBackground: String?
  @Field var selectionForeground: String?

  /// Palette overrides by index (0-255) on top of ghostty's default palette.
  @Field var palette: [String?]?
}
