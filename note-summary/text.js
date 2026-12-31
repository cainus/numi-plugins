// The note's words: counting them, telling a title from a body, and showing a summary.

const LEVELS = [
  { id: "15", label: "15 words", limit: () => 15 },
  { id: "50", label: "50 words", limit: () => 50 },
  { id: "100", label: "100 words", limit: () => 100 },
  { id: "250", label: "250 words", limit: () => 250 },
  { id: "tenth", label: "10%", limit: (words) => Math.round(words / 10), isShare: true },
]
export const FULL = { id: "full", label: "100%", limit: () => Infinity }
/** Fewer words than this say nothing about a note. */
const FEWEST = 5

/** The lengths a note of so many words can be cut to, shortest first, and the full note last. */
export function levelsFor(words) {
  const shorter = LEVELS.filter((level) => level.limit(words) < words && level.limit(words) >= FEWEST)
  return [...shorter.sort((a, b) => a.limit(words) - b.limit(words)), FULL]
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" })
export function countWords(text) {
  let words = 0
  for (const part of segmenter.segment(text)) if (part.isWordLike) words += 1
  return words
}

/** A note's opening heading stays as it is, above any summary, and is not counted. */
export function splitTitle(text) {
  const match = /^\s*(# [^\n]+)(?:\n|$)/u.exec(text)
  return match === null ? { title: "", body: text.trim() } : { title: match[1].trim(), body: text.slice(match[0].length).trim() }
}

/** A short name for one exact text (cyrb53), so a summary is known to be of these words. */
export function fingerprint(text) {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}-${text.length.toString(36)}`
}

const escape = (text) => text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;")

function inline(text) {
  return escape(text)
    .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/gu, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/`([^`]+)`/gu, '<code class="mdauth-inline-code">$1</code>')
    .replace(/\*\*(.+?)\*\*/gu, '<strong class="mdauth-strong">$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?![*\w])/gu, '$1<em class="mdauth-em">$2</em>')
}

/**
 * A summary's Markdown as HTML, one block to a line as the app shows a note. No line
 * breaks between the blocks: the note's face would show them.
 */
export function toHtml(markdown) {
  return markdown
    .split(/\n/u)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const heading = /^\s*(#{1,6})\s+(.*)$/u.exec(line)
      if (heading !== null) {
        const depth = heading[1].length
        return `<div class="cm-line note-summary-block mdauth-heading mdauth-heading-${depth}" role="heading" aria-level="${depth}">${inline(heading[2])}</div>`
      }
      const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/u.exec(line)
      if (item !== null) {
        const mark = /\d/u.test(item[2]) ? item[2] : "•"
        return `<div class="cm-line note-summary-item" style="margin-inline-start:${Math.min(3, Math.floor(item[1].length / 2))}em"><span>${mark}</span><span>${inline(item[3])}</span></div>`
      }
      return `<div class="cm-line note-summary-block">${inline(line.replace(/^\s*>\s?/u, ""))}</div>`
    })
    .join("")
}
