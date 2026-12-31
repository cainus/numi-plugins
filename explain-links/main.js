/**
 * Select text in a note or the chat panel and press Explain: the app's AI writes a note
 * that explains it, using this space's cards as context. Wherever explained text shows up
 * again it is underlined, and clicking it pans to its explainer.
 */
import { explainerOf, explainers, MARK, writeExplainer } from "./explain.js"
import { cleanTerm, cutsWord, findTerm, rangeOf, readText } from "./match.js"

export const sdk = "1.16"

const CHAT = "[data-chat-transcript-session-id]"
const NOTE = "[data-note-card-preview-mode], .cm-content"
const ROOTS = `.tl-shape, ${CHAT} article, ${CHAT} [data-turn-part], ${NOTE}`
/** The app's own popover over selected text, the same in chat and in notes. */
const APP_MENU = "[role='toolbar'][aria-label='Selection']"
/** Frames to give the app's popover to appear before Explain opens one of its own. */
const APP_MENU_WAIT = 10
const MAX_SELECTION = 1000
const PASSAGE = 1500

/** One run per open space; text outside any canvas (chat, Lens) belongs to the space last used. */
const runs = (globalThis[Symbol.for("explain-links.runs")] ??= { all: new Set(), active: null, made: 0 })

const css = (name) => `
::highlight(${name}) { text-decoration: underline solid 1.5px #4c8dff; }
::highlight(${name}-pending) { text-decoration: underline dotted 1.5px #4c8dff; }
html[data-explain-links-over] * { cursor: pointer !important; }
.explain-links-menu {
  position: fixed; inset: auto; margin: 0; padding: 3px; overflow: visible;
  background: var(--card-background, var(--card, #fff));
  color: var(--card-text, var(--card-foreground, #1a1a1a));
  border: 1px solid var(--app-border-color, var(--border, #ddd));
  border-radius: var(--app-corner-radius, var(--radius, 10px));
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.16);
}
.explain-links-menu button {
  all: unset; display: block; padding: 4px 10px; border-radius: 6px; cursor: pointer;
  font: 500 13px/1.4 system-ui, sans-serif;
}
.explain-links-menu button:hover, .explain-links-menu button:focus-visible {
  background: var(--app-subtle-background, var(--muted, #f0f0f0));
}
.explain-links-joined {
  all: unset; box-sizing: border-box; display: inline-flex; align-items: center; flex-shrink: 0;
  padding: 0 8px; cursor: pointer; white-space: nowrap; user-select: none;
}
.explain-links-joined:hover, .explain-links-joined:focus-visible { background: color-mix(in srgb, currentColor 9%, transparent); }
.explain-links-busy { display: flex; align-items: center; gap: 7px; padding: 7px 13px 7px 10px; font: 500 13px/1.4 system-ui, sans-serif; pointer-events: none; }
.explain-links-busy[hidden] { display: none; }
.explain-links-busy::before {
  content: ""; box-sizing: border-box; width: 12px; height: 12px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, currentColor 22%, transparent); border-top-color: #4c8dff;
  animation: explain-links-turn 0.8s linear infinite;
}
@keyframes explain-links-turn { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .explain-links-busy::before { animation: none; } }`

export default function explainLinks(ctx) {
  const { editor, notify, signal } = ctx
  const container = editor.getContainer()
  const doc = container.ownerDocument
  const win = doc.defaultView
  const name = `explain-links-${(runs.made += 1)}`

  const style = doc.createElement("style")
  style.textContent = css(name)
  doc.head.append(style)

  // ── Which text is this run's ──────────────────────────────────────────

  /** The outermost piece of readable text around a node, or null when another space owns it. */
  function rootOf(node) {
    let found = null
    let at = (node?.nodeType === 1 ? node : node?.parentElement)?.closest(ROOTS) ?? null
    while (at !== null) {
      found = at
      at = at.parentElement?.closest(ROOTS) ?? null
    }
    return found !== null && isOurs(found) ? found : null
  }
  function isOurs(root) {
    const canvas = root.closest(".tl-container")
    return canvas === null ? runs.active === self : canvas === container
  }
  const shapeIdOf = (root) => {
    const el = root.closest(".tl-shape")
    return el === null ? null : (el.dataset.shapeId ?? el.id)
  }

  // ── Underlines ────────────────────────────────────────────────────────

  let terms = explainers(editor)
  const pending = new Set()
  /** root element → [{ range, shapeId, length }], with a null shapeId while its note is being written. */
  const marks = new Map()
  const dirty = new Set()
  let timer = null

  function marksIn(root) {
    const wanted = [...terms, ...[...pending].map((entry) => ({ ...entry, shapeId: null }))]
    if (wanted.length === 0) return []
    const read = readText(root)
    const own = shapeIdOf(root)
    return wanted.flatMap((entry) =>
      // An explainer does not link to itself.
      entry.shapeId !== null && entry.shapeId === own
        ? []
        : findTerm(read.text, read.lowered, entry).map(([start, end]) => ({
            range: rangeOf(read, start, end), term: entry.term, shapeId: entry.shapeId, length: end - start,
          })),
    )
  }
  function paint() {
    timer = null
    const present = new Set()
    for (const el of doc.querySelectorAll(ROOTS)) {
      const root = rootOf(el)
      if (root !== null) present.add(root)
    }
    for (const root of marks.keys()) if (!present.has(root)) marks.delete(root)
    for (const root of present) if (dirty.has(root) || !marks.has(root)) marks.set(root, marksIn(root))
    dirty.clear()
    const all = [...marks.values()].flat()
    win.CSS.highlights.set(name, new win.Highlight(...all.filter((mark) => mark.shapeId !== null).map((mark) => mark.range)))
    win.CSS.highlights.set(`${name}-pending`, new win.Highlight(...all.filter((mark) => mark.shapeId === null).map((mark) => mark.range)))
  }
  // Not put off by further changes, so a streaming answer is underlined as it grows.
  const paintSoon = () => {
    timer ??= win.setTimeout(paint, 120)
  }
  const repaint = () => {
    terms = explainers(editor)
    marks.clear()
    paintSoon()
  }

  const watcher = new win.MutationObserver((changes) => {
    for (const change of changes) {
      const root = rootOf(change.target)
      if (root !== null) dirty.add(root)
    }
    paintSoon()
  })
  watcher.observe(doc.body, { childList: true, characterData: true, subtree: true })

  const marked = (record) => record?.meta?.[MARK] !== undefined
  const stopListening = editor.store.listen(
    ({ changes }) => {
      const touched =
        Object.values(changes.added).some(marked) ||
        Object.values(changes.removed).some(marked) ||
        Object.values(changes.updated).some(([from, to]) => from.meta?.[MARK] !== to.meta?.[MARK])
      if (touched) repaint()
    },
    { scope: "document" },
  )

  const self = { container, repaint }
  function activate(next) {
    if (runs.active === next) return
    const before = runs.active
    runs.active = next
    before?.repaint()
    next?.repaint()
  }

  // ── Following a link ──────────────────────────────────────────────────

  function markAt(x, y) {
    const hit = doc.elementFromPoint(x, y)
    if (hit === null) return null
    let root = rootOf(hit)
    // A card at rest may let the pointer through to the canvas under it.
    if (root === null && container.contains(hit) && hit.closest(".tl-canvas") !== null) {
      const id = editor.getShapeAtPoint(editor.screenToPage({ x, y }), { hitInside: true })?.id
      root = [...marks.keys()].find((el) => shapeIdOf(el) === id) ?? null
    }
    const under = (marks.get(root) ?? []).filter(
      (mark) =>
        mark.shapeId !== null &&
        [...mark.range.getClientRects()].some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom),
    )
    // Of two links on one word, the longer one says more precisely what was meant.
    return under.sort((a, b) => b.length - a.length)[0] ?? null
  }
  /** Where text is being written a plain click places the caret, so a link there takes ⌘. */
  const follows = (event) => event.metaKey || event.ctrlKey || !(event.target.closest?.("[contenteditable='true']"))

  /** `keepsEditing`: a note that arrives while the person is typing in another moves the view, not their caret. */
  function panTo(shapeId, { keepsEditing = false } = {}) {
    const bounds = editor.getShapePageBounds(shapeId)
    if (!bounds) return
    if (!keepsEditing || editor.getEditingShapeId() === null) {
      editor.setEditingShape(null)
      editor.select(shapeId)
    }
    editor.centerOnPoint(bounds.center, { animation: { duration: 420 } })
    if (doc.body.dataset.artifactLensActive === "true") notify("The explainer is on the canvas behind the Lens")
  }

  let press = null
  let follow = null
  const on = (target, type, handler, capture = true) => target.addEventListener(type, handler, { capture, signal })

  on(win, "pointerdown", (event) => {
    if (menu?.contains(event.target)) return
    closeMenu()
    const canvas = event.target.closest?.(".tl-container") ?? null
    if (canvas !== null) activate([...runs.all].find((run) => run.container === canvas) ?? null)
    follow = null
    press = event.button === 0 && follows(event) ? { x: event.clientX, y: event.clientY, mark: markAt(event.clientX, event.clientY) } : null
  })
  on(win, "pointerup", (event) => {
    if (menu?.contains(event.target)) return
    const still = press !== null && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5
    const picked = doc.getSelection()?.isCollapsed === false
    if (still && press.mark !== null && !picked) {
      const { shapeId } = press.mark
      follow = shapeId
      // After the canvas has finished with this press, which may select the card under it.
      win.setTimeout(() => !signal.aborted && panTo(shapeId), 0)
    } else if (event.button === 0) win.setTimeout(offerMenu, 0)
    press = null
  })
  on(win, "click", (event) => {
    if (follow === null) return
    follow = null
    event.preventDefault()
    event.stopPropagation()
  })

  let frame = null
  const setOver = (isOver) => doc.documentElement.toggleAttribute("data-explain-links-over", isOver)
  on(win, "pointermove", (event) => {
    if (frame !== null || marks.size === 0) return
    frame = win.requestAnimationFrame(() => {
      frame = null
      const isOver = event.buttons === 0 && follows(event) && markAt(event.clientX, event.clientY) !== null
      if (isOver || self.isOver) setOver(isOver)
      self.isOver = isOver
    })
  })

  // ── The menu ──────────────────────────────────────────────────────────

  /** Explain where it is offered now: its own popover, or its button in the app's. */
  let menu = null
  let joined = null
  let offer = 0
  function closeMenu() {
    offer += 1
    menu?.remove()
    menu = null
    joined?.style.removeProperty("translate")
    joined = null
  }
  /** A popover of its own cannot follow the text; the app's looks after itself. */
  const closeOwnMenu = () => joined === null && closeMenu()
  function pickedText() {
    const selection = doc.getSelection()
    if (selection === null || selection.isCollapsed || selection.rangeCount !== 1) return null
    const range = selection.getRangeAt(0)
    const root = rootOf(range.startContainer)
    // A triple click ends the range at the start of the next block.
    if (root === null || (!root.contains(range.endContainer) && range.endOffset !== 0)) return null
    const from = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement
    // Chat text has no card behind it, and the editor throws when asked for a null one.
    const cardId = shapeIdOf(root)
    const isNote = from.closest(NOTE) !== null || (cardId !== null && editor.getShape(cardId)?.type === "note-card")
    if (!isNote && from.closest(CHAT) === null) return null
    const term = cleanTerm(selection.toString())
    if (term.length < 2 || term.length > MAX_SELECTION) return null
    return { term, partial: cutsWord(range), range: range.cloneRange(), root }
  }
  const boxesOf = (range) => [...range.getClientRects()].filter((box) => box.width > 0)
  /** Below the text: the app's own selection toolbar sits above it, and drops below only at the window's top. */
  function putBelow(el, boxes) {
    const [first, last] = [boxes[0], boxes.at(-1)]
    const { width, height } = el.getBoundingClientRect()
    const gap = first.top < 48 ? 50 : 6
    el.style.left = `${Math.max(8, Math.min(last.right - width / 2, win.innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(last.bottom + gap, win.innerHeight - height - 8))}px`
  }
  /** False once the text is scrolled out of the window or out of the box it scrolls in. */
  function isInView(range, box) {
    const x = (box.left + box.right) / 2
    const y = (box.top + box.bottom) / 2
    if (x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) return false
    const start = range.startContainer
    for (let el = start.nodeType === 1 ? start : start.parentElement; el !== null && el !== doc.body; el = el.parentElement) {
      if (win.getComputedStyle(el).overflowY === "visible") continue
      const frame = el.getBoundingClientRect()
      if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) return false
    }
    return true
  }
  /** Says "Explaining…" under the text, and stays with it as things move. Answers how to take it away. */
  function showBusy({ term, range }) {
    const chip = doc.createElement("div")
    chip.className = "explain-links-menu explain-links-busy"
    chip.dataset.explainLinks = ""
    chip.popover = "manual"
    chip.setAttribute("role", "status")
    chip.textContent = "Explaining…"
    doc.body.append(chip)
    chip.showPopover()
    let next = null
    let at = range
    function follow() {
      next = win.requestAnimationFrame(follow)
      // A card that redraws leaves the old range empty: move to the same words in the new text.
      if (boxesOf(at).length === 0) {
        at = [...marks.values()].flat().find((mark) => mark.shapeId === null && mark.term === term && boxesOf(mark.range).length > 0)?.range ?? at
      }
      const boxes = boxesOf(at)
      // With no text left to stand under, it waits where it was.
      if (boxes.length === 0) return
      chip.hidden = !isInView(at, boxes.at(-1))
      if (!chip.hidden) putBelow(chip, boxes)
    }
    follow()
    const stop = () => {
      win.cancelAnimationFrame(next)
      chip.remove()
      signal.removeEventListener("abort", stop)
    }
    signal.addEventListener("abort", stop)
    return stop
  }
  /** The app's popover for this selection. One left open over other text does not count. */
  function appMenuFor({ range }) {
    const chat = (range.startContainer.parentElement ?? range.startContainer).closest(CHAT)
    if (chat !== null) return chat.querySelector(APP_MENU)
    const boxes = boxesOf(range)
    if (boxes.length === 0) return null
    const [top, bottom] = [boxes[0].top - 80, boxes.at(-1).bottom + 80]
    return [...doc.querySelectorAll(APP_MENU)].find((bar) => {
      const box = bar.getBoundingClientRect()
      return bar.closest(CHAT) === null && box.width > 0 && box.bottom > top && box.top < bottom
    }) ?? null
  }
  function explainButton(picked) {
    const button = doc.createElement("button")
    button.type = "button"
    button.textContent = "Explain"
    button.addEventListener("click", () => {
      closeMenu()
      dropSelection(picked)
      void explain(picked)
    })
    return button
  }
  /** Lets go of the selection in the way that also closes the app's popover. */
  function dropSelection({ range }) {
    const from = range.startContainer.parentElement ?? range.startContainer
    const selection = doc.getSelection()
    // The note editor follows its caret, not an empty selection.
    if (from.closest("[contenteditable='true']") !== null) selection?.collapseToEnd()
    else selection?.removeAllRanges()
    // The chat looks at the selection again only when the mouse is let go.
    from.closest(CHAT)?.dispatchEvent(new win.MouseEvent("mouseup"))
  }
  /** Keeps the selection, and keeps the press from the canvas. */
  function holdPress(el) {
    el.addEventListener("pointerdown", (event) => { event.preventDefault(); event.stopPropagation() })
    el.addEventListener("mousedown", (event) => event.preventDefault())
  }
  function joinAppMenu(bar, picked) {
    const button = explainButton(picked)
    button.className = "explain-links-joined"
    button.dataset.explainLinks = ""
    holdPress(button)
    const beside = bar.querySelector("button")
    if (beside !== null) {
      const { height, borderRadius, fontFamily, fontSize, fontWeight, color } = win.getComputedStyle(beside)
      Object.assign(button.style, { height, borderRadius, fontFamily, fontSize, fontWeight, color })
    }
    bar.append(button)
    menu = button
    joined = bar
    // The app placed its popover without counting on one more button.
    const edge = Math.min(win.innerWidth, bar.closest(CHAT)?.getBoundingClientRect().right ?? Infinity) - 8
    const over = bar.getBoundingClientRect().right - edge
    if (over > 0) bar.style.translate = `${-over}px 0`
  }
  function openOwnMenu(picked) {
    const boxes = boxesOf(picked.range)
    if (boxes.length === 0) return
    menu = doc.createElement("div")
    menu.className = "explain-links-menu"
    menu.dataset.explainLinks = ""
    menu.popover = "manual"
    menu.setAttribute("role", "menu")
    holdPress(menu)
    const button = explainButton(picked)
    button.setAttribute("role", "menuitem")
    menu.append(button)
    doc.body.append(menu)
    menu.showPopover()
    putBelow(menu, boxes)
  }
  function offerMenu() {
    if (signal.aborted) return
    const picked = pickedText()
    if (picked === null) return
    closeMenu()
    const mine = offer
    let frames = 0
    const attempt = () => {
      if (signal.aborted || mine !== offer) return
      const bar = appMenuFor(picked)
      if (bar !== null) joinAppMenu(bar, picked)
      else if ((frames += 1) < APP_MENU_WAIT) win.requestAnimationFrame(attempt)
      else openOwnMenu(picked)
    }
    win.requestAnimationFrame(attempt)
  }
  on(win, "keyup", (event) => {
    if (event.key.startsWith("Arrow") && event.shiftKey) offerMenu()
  })
  on(win, "keydown", (event) => !menu?.contains(event.target) && closeOwnMenu())
  on(win, "wheel", closeOwnMenu)
  on(win, "scroll", closeOwnMenu)
  on(win, "resize", closeOwnMenu)
  on(doc, "selectionchange", () => doc.getSelection()?.isCollapsed !== false && closeMenu())

  function passageAround({ range, root }) {
    const read = readText(root)
    const at = read.nodes.findIndex((node, i) => node === range.startContainer && read.offsets[i] >= range.startOffset)
    const start = Math.max(0, at - PASSAGE)
    return read.text.slice(start, start + 2 * PASSAGE)
  }

  async function explain(picked) {
    const { term, partial, root } = picked
    const known = explainerOf(editor, term)
    if (known !== null) return panTo(known.shapeId)
    if ([...pending].some((entry) => entry.term === term)) return
    const entry = { term, partial }
    pending.add(entry)
    repaint()
    const stopBusy = showBusy(picked)
    try {
      const shapeId = await writeExplainer(ctx, { term, partial, passage: passageAround(picked), sourceShapeId: shapeIdOf(root) })
      if (shapeId !== null && !signal.aborted) panTo(shapeId, { keepsEditing: true })
    } catch (error) {
      if (!signal.aborted) notify("Couldn't explain that", { tone: "error", description: String(error.message).slice(0, 240) })
    } finally {
      stopBusy()
      pending.delete(entry)
      if (!signal.aborted) repaint()
    }
  }

  // ── Start and stop ────────────────────────────────────────────────────

  runs.all.add(self)
  if (runs.active === null || editor.getInstanceState().isFocused) activate(self)
  repaint()
  signal.addEventListener("abort", () => {
    runs.all.delete(self)
    if (runs.active === self) {
      runs.active = null
      activate([...runs.all][0] ?? null)
    }
    watcher.disconnect()
    stopListening()
    win.clearTimeout(timer)
    timer = -1
    if (frame !== null) win.cancelAnimationFrame(frame)
    setOver(false)
    closeMenu()
    style.remove()
    win.CSS.highlights.delete(name)
    win.CSS.highlights.delete(`${name}-pending`)
  })
}
