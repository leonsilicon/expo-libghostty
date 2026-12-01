package expo.modules.libghostty

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

// How the view's styling props become drawing: kept free of Android types so it can be tested on
// the JVM.

/**
 * The first family of a CSS-style `font-family` list (`"A B", C, monospace`), unquoted, or null for
 * an empty one. Android resolves one family; the bundled and system fonts cover what it lacks.
 */
internal fun firstFontFamily(list: String?): String? {
  val first = list?.split(',')?.firstOrNull()?.trim() ?: return null
  val unquoted =
    if (first.length >= 2 && (first[0] == '"' || first[0] == '\'') && first.last() == first[0]) {
      first.substring(1, first.length - 1)
    } else {
      first
    }
  return unquoted.trim().ifEmpty { null }
}

/** The `cursorStyle` prop as the snapshot's cursor style, or null to draw the program's. */
internal fun cursorStyleOf(name: String?): Int? = when (name) {
  "block" -> CURSOR_STYLE_BLOCK
  "block_hollow" -> CURSOR_STYLE_BLOCK_HOLLOW
  "bar" -> CURSOR_STYLE_BAR
  "underline" -> CURSOR_STYLE_UNDERLINE
  else -> null
}

/** `opacity` (0–1, NaN as 1) applied to an opaque ARGB color. */
internal fun withOpacity(color: Int, opacity: Float): Int {
  val clamped = if (opacity.isNaN()) 1f else opacity.coerceIn(0f, 1f)
  val alpha = (clamped * 255f).roundToInt()
  return (alpha shl 24) or (color and 0x00FFFFFF)
}

/** A length in dp as whole pixels, at least one. */
internal fun wholePixels(dp: Float, density: Float): Int = max(1, (dp * density).roundToInt())

/** Where the cursor is drawn within its cell, in pixels: a rectangle to fill, or to outline. */
internal data class CursorRect(
  val left: Float,
  val top: Float,
  val right: Float,
  val bottom: Float,
  /** The outline's stroke width; 0 for a filled rectangle. */
  val stroke: Float,
)

/**
 * The cursor of [style] in a cell of [cellWidth] × [cellHeight] at its origin, with bars and
 * underlines [thickness] wide and a hollow block's outline [outline] wide. The outline is inset by
 * half its width, so it stays inside the cell.
 */
internal fun cursorRect(
  style: Int,
  cellWidth: Float,
  cellHeight: Float,
  thickness: Float,
  outline: Float,
): CursorRect = when (style) {
  CURSOR_STYLE_BAR -> CursorRect(0f, 0f, thickness, cellHeight, 0f)
  CURSOR_STYLE_UNDERLINE -> CursorRect(0f, cellHeight - thickness, cellWidth, cellHeight, 0f)
  CURSOR_STYLE_BLOCK_HOLLOW ->
    CursorRect(outline / 2, outline / 2, cellWidth - outline / 2, cellHeight - outline / 2, outline)
  else -> CursorRect(0f, 0f, cellWidth, cellHeight, 0f)
}

/**
 * A cell's size and baseline in pixels: [cell] (dp) at whole pixels when the host fixed one, else
 * the font's own; a fixed cell without a baseline keeps the font's, centered in any extra height.
 */
internal data class CellSize(val width: Float, val height: Int, val baseline: Float)

internal fun cellSize(
  fontAdvance: Float,
  fontAscent: Float,
  fontDescent: Float,
  density: Float,
  cell: Triple<Float, Float, Float?>?,
): CellSize {
  val natural = fontAscent + fontDescent
  val naturalHeight = kotlin.math.ceil(natural).toInt()
  if (cell == null) return CellSize(fontAdvance, naturalHeight, fontAscent)
  val height = wholePixels(cell.second, density)
  val baseline = cell.third?.let { it * density } ?: (fontAscent + (height - natural) / 2f)
  return CellSize(wholePixels(cell.first, density).toFloat(), height, baseline)
}

/** Columns of [cellWidth] that fit [width] pixels, at least [minimum]. */
internal fun fittingCells(width: Int, cellWidth: Float, minimum: Int): Int =
  max(minimum, floor(width / cellWidth + 1e-4f).toInt())
