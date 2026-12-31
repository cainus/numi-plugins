// Enough Markdown for an agent's replies. It builds elements, never HTML.
import { createElement as h } from "react"

const INLINE = /(`[^`\n]+`)|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g

function inline(text) {
  const out = []
  let at = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) out.push(text.slice(at, match.index))
    const key = match.index
    if (match[1]) out.push(h("code", { key }, match[1].slice(1, -1)))
    else if (match[2]) out.push(h("strong", { key }, match[2]))
    else out.push(h("a", { key, href: match[4], target: "_blank", rel: "noreferrer" }, match[3]))
    at = match.index + match[0].length
  }
  out.push(text.slice(at))
  return out
}

export function markdown(source) {
  const blocks = []
  const lines = source.split("\n")
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const key = i
    if (/^\s*```/.test(line)) {
      const code = []
      for (i += 1; i < lines.length && !/^\s*```/.test(lines[i]); i += 1) code.push(lines[i])
      blocks.push(h("pre", { key }, code.join("\n")))
      continue
    }
    if (line.trim() === "") continue
    // Tables stay as written, in letters of one width.
    if (/^\s*\|/.test(line)) {
      const rows = [line]
      while (/^\s*\|/.test(lines[i + 1] ?? "")) rows.push(lines[(i += 1)])
      blocks.push(h("pre", { key }, rows.join("\n")))
      continue
    }
    const heading = /^#{1,6}\s+(.*)/.exec(line)
    const item = /^(\s*)([-*]|\d+[.)])\s+(.*)/.exec(line)
    if (heading) blocks.push(h("p", { key }, h("strong", null, inline(heading[1]))))
    else if (item) {
      const mark = /\d/.test(item[2]) ? item[2] : "•"
      blocks.push(h("div", { key, className: "agent-branch-item", style: { marginLeft: item[1].length * 6 } }, h("span", null, mark), h("span", null, inline(item[3]))))
    } else blocks.push(h("p", { key }, inline(line)))
  }
  return blocks
}
