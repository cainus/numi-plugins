// Finding explained words in what is on screen: text in, DOM ranges out.

const WORD = /[\p{L}\p{N}_]/u
const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,div,section,article"
const SKIP = "button,input,textarea,select,script,style,svg,[aria-hidden='true'],[data-explain-links]"

/** The words a link is kept under: one line, without the comma or full stop swept up at its end. */
export function cleanTerm(text) {
  const line = text.replace(/\s+/gu, " ").trim()
  return line.replace(/[\s.,;:!?]+$/u, "") || line
}

/** Lower case that keeps every character's place, so an offset in it is an offset in the text. */
function lower(text) {
  let out = ""
  for (let i = 0; i < text.length; i += 1) {
    const small = text[i].toLowerCase()
    out += small.length === 1 ? small : text[i]
  }
  return out
}

/** Short capitals ("AI", "IT") are names, so they match only as written. */
const isAcronym = (term) => term.length <= 5 && /\p{Lu}/u.test(term) && term === term.toUpperCase()

export const sameTerm = (a, b) => (isAcronym(a) || isAcronym(b) ? a === b : lower(a) === lower(b))

/** Where `term` is in `text`: whole words, unless it was picked out of the middle of one. */
export function findTerm(text, lowered, { term, partial }) {
  const exact = isAcronym(term)
  const hay = exact ? text : lowered
  const needle = exact ? term : lower(term)
  const found = []
  if (needle === "") return found
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
    const end = at + needle.length
    const cutsStart = at > 0 && WORD.test(text[at - 1]) && WORD.test(text[at])
    const cutsEnd = end < text.length && WORD.test(text[end]) && WORD.test(text[end - 1])
    if (partial || (!cutsStart && !cutsEnd)) found.push([at, end])
  }
  return found
}

/** A root's text as one line, with the node and offset each character came from. */
export function readText(root) {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []
  const offsets = []
  let text = ""
  let block = null
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement
    if (parent === null || parent.closest(SKIP) !== null) continue
    const own = parent.closest(BLOCK)
    if (own !== block && text !== "" && !text.endsWith(" ")) {
      text += " "
      nodes.push(node)
      offsets.push(0)
    }
    block = own
    for (let i = 0; i < node.data.length; i += 1) {
      const isSpace = /\s/u.test(node.data[i])
      if (isSpace && (text === "" || text.endsWith(" "))) continue
      text += isSpace ? " " : node.data[i]
      nodes.push(node)
      offsets.push(i)
    }
  }
  return { text, lowered: lower(text), nodes, offsets }
}

export function rangeOf(read, start, end) {
  const range = read.nodes[start].ownerDocument.createRange()
  range.setStart(read.nodes[start], read.offsets[start])
  range.setEnd(read.nodes[end - 1], read.offsets[end - 1] + 1)
  return range
}

/** True when a selection starts or ends inside a word. */
export function cutsWord(range) {
  const picked = range.toString()
  const { startContainer: a, startOffset, endContainer: b, endOffset } = range
  const before = a.nodeType === 3 ? a.data[startOffset - 1] : undefined
  const after = b.nodeType === 3 ? b.data[endOffset] : undefined
  return (
    (before !== undefined && WORD.test(before) && WORD.test(picked[0] ?? "")) ||
    (after !== undefined && WORD.test(after) && WORD.test(picked.at(-1) ?? ""))
  )
}
