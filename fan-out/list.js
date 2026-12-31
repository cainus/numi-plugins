// Finds the separate things in selected chat text.
const MAX_THING = 4000
const MARKER = /^\s*(?:[-*•–]|\d+[.)])\s+/

/** The part of the selection that lies inside an element, as text. */
function selectedIn(range, el) {
  if (!range.intersectsNode(el)) return ""
  const part = el.ownerDocument.createRange()
  part.selectNodeContents(el)
  if (range.compareBoundaryPoints(range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
  if (range.compareBoundaryPoints(range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
  return part.toString().trim()
}
const outermost = (items) => items.filter((el) => !items.some((other) => other !== el && other.contains(el)))
const clean = (texts) => texts.map((text) => text.trim().slice(0, MAX_THING)).filter(Boolean)

/**
 * List items first, whole even when the selection cuts one short; then table rows; then lines.
 * An item keeps its own sub-list, unless it is the only one touched: then the sub-list counts.
 */
export function thingsIn(selection, chat) {
  const range = selection.getRangeAt(0)
  const touched = (css) => [...chat.querySelectorAll(css)].filter((el) => selectedIn(range, el) !== "")
  const items = touched("li")
  let level = outermost(items)
  while (level.length === 1) {
    const inside = outermost(items.filter((el) => el !== level[0] && level[0].contains(el)))
    if (inside.length === 0) break
    level = inside
  }
  if (level.length > 0) return clean(level.map((el) => el.innerText))
  const rows = touched("tbody tr")
  if (rows.length > 0) return clean(rows.map((row) => [...row.cells].map((cell) => cell.innerText.trim()).join(" | ")))
  return clean(selection.toString().split("\n").map((line) => line.replace(MARKER, "")))
}
