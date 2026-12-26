package expo.modules.productscanner

import android.graphics.Path

/**
 * A closed path through [edge], pairs of x and y from 0 to 1, on a square with this [side]. It curves from
 * the middle of one step to the middle of the next, so the pixels of the mask do not show.
 */
internal fun smoothOutline(edge: List<Float>, side: Float) = Path().apply {
  if (edge.isEmpty()) return@apply
  fun at(index: Int) = edge[index % edge.size] * side
  fun halfway(index: Int) = (at(index) + at(index + 2)) / 2
  moveTo(halfway(0), halfway(1))
  for (x in 2..edge.size step 2) quadTo(at(x), at(x + 1), halfway(x), halfway(x + 1))
  close()
}
