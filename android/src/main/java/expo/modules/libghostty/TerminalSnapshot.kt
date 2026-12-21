package expo.modules.libghostty

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray

internal data class TerminalSnapshot(val metadata: Map<String, Any>, val redraw: ByteArray) {
  companion object {
    fun load(url: String, key: String?, terminal: String): TerminalSnapshot {
      val connection = URL(url).openConnection() as HttpURLConnection
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 8000
      connection.readTimeout = 8000
      if (key != null) connection.setRequestProperty("Authorization", "Bearer $key")
      val body = try {
        when (connection.responseCode) {
          200 -> connection.inputStream.use { input ->
            val output = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            while (true) {
              val size = input.read(chunk)
              if (size < 0) break
              if (output.size() + size > 12_000_000) throw IOException("Terminal snapshot is too large.")
              output.write(chunk, 0, size)
            }
            output.toString(Charsets.UTF_8.name())
          }
          401 -> throw IOException("The Mac rejected this access key.")
          else -> throw IOException("The Mac service is unavailable.")
        }
      } finally {
        connection.disconnect()
      }
      val entries = JSONArray(body)
      val entry = (0 until entries.length()).asSequence().map { entries.getJSONObject(it) }
        .firstOrNull { it.getString("id") == terminal } ?: throw IOException("This terminal is no longer running.")
      val screen = entry.optJSONObject("screen") ?: throw IOException("Terminal output is unavailable.")
      val cols = screen.getInt("cols")
      val rows = screen.getInt("rows")
      val vt = screen.getString("vt")
      if (cols !in 1..500 || rows !in 1..500 || cols * rows > 100_000 || vt.length > 2_000_000) {
        throw IOException("Terminal snapshot is too large.")
      }
      val shape = when (screen.getString("cursorStyle")) {
        "block" -> 2
        "underline" -> 4
        "bar" -> 6
        else -> throw IOException("Invalid terminal cursor style.")
      }
      return TerminalSnapshot(
        mapOf("title" to entry.getString("title"), "workspace" to entry.getString("workspace"),
          "cwd" to entry.getString("cwd"), "cols" to cols, "rows" to rows),
        "\u001b[$shape q$vt\u001b[3J".toByteArray(Charsets.UTF_8),
      )
    }
  }
}
