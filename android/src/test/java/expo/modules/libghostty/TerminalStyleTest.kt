package expo.modules.libghostty

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TerminalStyleTest {
  @Test
  fun `the first family of a font list is resolved, unquoted`() {
    assertEquals("VRCode Mono", firstFontFamily("\"VRCode Mono\", Symbols, monospace"))
    assertEquals("Fira Code", firstFontFamily(" 'Fira Code' "))
    assertEquals("monospace", firstFontFamily("monospace"))
    assertNull(firstFontFamily(" , monospace"))
    assertNull(firstFontFamily(null))
  }

  @Test
  fun `cursor style names map to the snapshot's styles`() {
    assertEquals(CURSOR_STYLE_BLOCK, cursorStyleOf("block"))
    assertEquals(CURSOR_STYLE_BLOCK_HOLLOW, cursorStyleOf("block_hollow"))
    assertEquals(CURSOR_STYLE_BAR, cursorStyleOf("bar"))
    assertEquals(CURSOR_STYLE_UNDERLINE, cursorStyleOf("underline"))
    // Unknown or unset: the program's shape is drawn.
    assertNull(cursorStyleOf("beam"))
    assertNull(cursorStyleOf(null))
  }

  @Test
  fun `background opacity replaces the alpha of an opaque color`() {
    assertEquals(0x801E1E1E.toInt(), withOpacity(0xFF1E1E1E.toInt(), 0.5f))
    assertEquals(0x001E1E1E, withOpacity(0xFF1E1E1E.toInt(), 0f))
    assertEquals(0xFF1E1E1E.toInt(), withOpacity(0xFF1E1E1E.toInt(), 2f))
    assertEquals(0xFF1E1E1E.toInt(), withOpacity(0xFF1E1E1E.toInt(), Float.NaN))
  }

  @Test
  fun `bars, underlines and hollow blocks are drawn at their thickness inside the cell`() {
    assertEquals(CursorRect(0f, 0f, 3f, 20f, 0f), cursorRect(CURSOR_STYLE_BAR, 10f, 20f, 3f, 2f))
    assertEquals(
      CursorRect(0f, 17f, 10f, 20f, 0f),
      cursorRect(CURSOR_STYLE_UNDERLINE, 10f, 20f, 3f, 2f),
    )
    assertEquals(
      CursorRect(1f, 1f, 9f, 19f, 2f),
      cursorRect(CURSOR_STYLE_BLOCK_HOLLOW, 10f, 20f, 3f, 2f),
    )
    assertEquals(CursorRect(0f, 0f, 10f, 20f, 0f), cursorRect(CURSOR_STYLE_BLOCK, 10f, 20f, 3f, 2f))
  }

  @Test
  fun `a fixed cell is drawn at whole pixels, with the font's baseline centered by default`() {
    // The font: an 8.4 px advance, 15.2 px above the baseline and 4.1 below.
    assertEquals(CellSize(8.4f, 20, 15.2f), cellSize(8.4f, 15.2f, 4.1f, 2f, null))
    // 7.3 × 12.26 dp at 2 px per dp.
    val fixed = cellSize(8.4f, 15.2f, 4.1f, 2f, Triple(7.3f, 12.26f, null))
    assertEquals(15f, fixed.width)
    assertEquals(25, fixed.height)
    assertEquals(15.2f + (25 - 19.3f) / 2f, fixed.baseline, 1e-4f)
    assertEquals(20f, cellSize(8.4f, 15.2f, 4.1f, 2f, Triple(7.3f, 12.26f, 10f)).baseline)
  }

  @Test
  fun `a view sized to whole cells holds exactly that many`() {
    assertEquals(80, fittingCells(1200, 15f, 2))
    assertEquals(79, fittingCells(1199, 15f, 2))
    assertEquals(2, fittingCells(10, 15f, 2))
  }
}
