package expo.modules.libghostty

import android.util.Base64
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class ExpoLibghosttyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoLibghostty")

    View(ExpoLibghosttyView::class) {
      Events("onInput", "onResize", "onBell", "onTitleChange", "onDirectoryChange", "onCursorMove")

      // Base font size in dp (default 14); applied live, the grid reflows.
      Prop("fontSize") { view: ExpoLibghosttyView, size: Float ->
        view.setFontSize(size)
      }

      // The cell font, as React Native's Text resolves fontFamily (first family of a list).
      Prop("fontFamily") { view: ExpoLibghosttyView, family: String? ->
        view.setFontFamily(family)
      }

      // A fixed cell size in dp instead of the font's; null measures the font.
      Prop("cell") { view: ExpoLibghosttyView, cell: TerminalCellRecord? ->
        view.setCell(cell)
      }

      // Opacity of the default background (0–1), as ghostty's background-opacity.
      Prop("backgroundOpacity") { view: ExpoLibghosttyView, opacity: Float? ->
        view.setBackgroundOpacity(opacity)
      }

      // A cursor style over the program's: block, block_hollow, bar or underline.
      Prop("cursorStyle") { view: ExpoLibghosttyView, style: String? ->
        view.setCursorStyle(style)
      }

      // Bar width, underline height and hollow outline in dp.
      Prop("cursorThickness") { view: ExpoLibghosttyView, thickness: Float? ->
        view.setCursorThickness(thickness)
      }

      // Display-only: no focus, keyboard or input; touches reach the parent.
      Prop("readOnly") { view: ExpoLibghosttyView, readOnly: Boolean? ->
        view.setReadOnly(readOnly ?: false)
      }

      // Theme colors (ghostty config syntax); null clears to the defaults.
      Prop("theme") { view: ExpoLibghosttyView, theme: TerminalThemeRecord? ->
        view.setTheme(theme)
      }

      // PTY output bytes (base64) → terminal grid.
      AsyncFunction("write") { view: ExpoLibghosttyView, base64: String ->
        val data = try {
          Base64.decode(base64, Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
          throw InvalidBase64Exception(e)
        }
        view.write(data)
      }

      // PTY output bytes → terminal grid.
      AsyncFunction("writeBytes") { view: ExpoLibghosttyView, bytes: ByteArray ->
        view.write(bytes)
      }

      // PTY output as UTF-8 text → terminal grid.
      AsyncFunction("writeText") { view: ExpoLibghosttyView, text: String ->
        view.write(text.toByteArray(Charsets.UTF_8))
      }

      // Read a single app-cache PTY chunk as native bytes, then release the file.
      AsyncFunction("writeFile") Coroutine { view: ExpoLibghosttyView, name: String ->
        require(name.startsWith("pty-") && name.endsWith(".vt") && name.all {
          it.isLetterOrDigit() || it == '-' || it == '.'
        }) { "Invalid cached terminal output." }
        val output = withContext(Dispatchers.IO) {
          val file = File(File(view.context.cacheDir, "terminal-output"), name)
          try {
            require(file.length() in 1L..262_144L) { "Invalid cached terminal output size." }
            file.readBytes()
          } finally {
            file.delete()
          }
        }
        withContext(Dispatchers.Main.immediate) { view.write(output) }
      }

      AsyncFunction("fetchSnapshot") Coroutine { view: ExpoLibghosttyView, url: String, key: String?, terminal: String ->
        view.fetchSnapshot(url, key, terminal)
      }

      AsyncFunction("showSnapshot") { view: ExpoLibghosttyView, revision: Int ->
        view.showSnapshot(revision)
      }

      // PTY exited.
      AsyncFunction("finish") { view: ExpoLibghosttyView, exitCode: Int ->
        view.finish(exitCode)
      }

      // Keyboard focus, as a tap gives it.
      AsyncFunction("focus") { view: ExpoLibghosttyView ->
        view.focusTerminal()
      }

      OnViewDestroys { view: ExpoLibghosttyView ->
        view.destroy()
      }
    }
  }
}

internal class InvalidBase64Exception(cause: Throwable) :
  CodedException("expected base64-encoded terminal output", cause)

internal class TerminalCellRecord : Record {
  @Field val width: Float = 0f
  @Field val height: Float = 0f
  @Field val baseline: Float? = null
}

internal class TerminalThemeRecord : Record {
  @Field val background: String? = null
  @Field val foreground: String? = null
  @Field val cursorColor: String? = null
  @Field val selectionBackground: String? = null
  @Field val selectionForeground: String? = null

  /** Palette overrides by index (0-255) on top of ghostty's default palette. */
  @Field val palette: List<String?>? = null
}
