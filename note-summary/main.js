/**
 * Puts a small button in the upper right corner of every note. It opens a slider that shows
 * the note at 15, 50, 100 or 250 words, at 10% or in full, whichever are shorter than the note. The app's AI writes the summary, which
 * stands in for the text on the canvas only: the note's file is never changed.
 */
import { summarize } from "./summarize.js"
import { countWords, fingerprint, FULL, levelsFor, splitTitle, toHtml } from "./text.js"

export const sdk = "1.16"

/** On the card: null for the full note, else { level, source, text }: which summary, of which words. */
const MARK = "script-note-summary"
const NOTES = ".tl-shape[data-shape-type='note-card']:not(.tl-shape-background)"
const FACE = "[data-note-card-preview-mode]"
const ORIGINAL = `${FACE}:not([data-note-summary])`
/** After the last change to a summarized note, so that writing in it costs one summary. */
const SETTLE_MS = 1500

const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h7.5M2.5 12h4"/></svg>'

const CSS = `
[data-note-summary-shown] ${ORIGINAL} { display: none !important; }
[data-note-summary] .note-summary-block + .cm-line, [data-note-summary] .note-summary-item + .note-summary-block { margin-top: 0.6em; }
[data-note-summary] .note-summary-item { display: flex; gap: 0.5em; }
[data-note-summary] .note-summary-item + .note-summary-item { margin-top: 0.2em; }
.note-summary-button {
  all: unset; box-sizing: border-box; position: absolute; top: 7px; right: 7px; z-index: 1;
  display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 5px; border-radius: 7px;
  font: 500 11px/1 system-ui, sans-serif; white-space: nowrap; cursor: pointer; pointer-events: all; user-select: none;
  color: var(--card-text, var(--card-foreground, #1a1a1a));
  background: color-mix(in srgb, var(--card-background, var(--card, #fff)) 85%, transparent);
  opacity: 0.55; transition: opacity 160ms;
}
.note-summary-button[hidden] { display: none; }
.note-summary-button:hover, .note-summary-button:focus-visible, .note-summary-button[aria-expanded="true"],
.note-summary-button[data-look="summary"], .note-summary-button[data-look="busy"] { opacity: 1; }
.note-summary-button:hover, .note-summary-button[aria-expanded="true"], .note-summary-button[data-look="summary"] {
  background: var(--app-subtle-background, var(--muted, #f0f0f0));
}
.note-summary-button:focus-visible { outline: 2px solid #4c8dff; }
.note-summary-spinner {
  box-sizing: border-box; width: 12px; height: 12px; margin: 1px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, currentColor 22%, transparent); border-top-color: #4c8dff;
  animation: note-summary-turn 0.8s linear infinite;
}
@keyframes note-summary-turn { to { transform: rotate(1turn); } }
.note-summary-panel {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; padding: 12px 14px 11px;
  font: 13px/1.4 system-ui, sans-serif;
  background: var(--card-background, var(--card, #fff)); color: var(--card-text, var(--card-foreground, #1a1a1a));
  border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: var(--app-corner-radius, var(--radius, 10px));
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.16);
}
.note-summary-panel input { display: block; width: calc(100% - 44px); height: 18px; margin: 0 22px; accent-color: #4c8dff; cursor: pointer; }
.note-summary-stops { position: relative; height: 20px; margin: 3px 30px 0; }
.note-summary-stops button {
  all: unset; position: absolute; transform: translateX(-50%); padding: 1px 4px; border-radius: 5px;
  font-size: 12px; white-space: nowrap; cursor: pointer; opacity: 0.65;
}
.note-summary-stops button:hover { opacity: 1; }
.note-summary-stops button[data-on] { opacity: 1; font-weight: 600; }
.note-summary-status { margin-top: 7px; font-size: 12px; text-align: center; opacity: 0.75; }
@media (prefers-reduced-motion: reduce) { .note-summary-button { transition: none; } .note-summary-spinner { animation: none; } }`

const amount = (words) => `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`

export default function noteSummary(ctx) {
  const { editor, commands, helpers, notify, temp, signal } = ctx
  const container = editor.getContainer()
  const doc = container.ownerDocument
  const win = doc.defaultView
  const style = doc.createElement("style")
  style.textContent = CSS
  doc.head.append(style)

  // ── What a card should show ───────────────────────────────────────────

  /** card id → the summary being written for it */
  const jobs = new Map()
  const timers = new Map()
  /** card id → { text, … }, so that unchanged words are not counted again at every redraw */
  const reads = new Map()

  function read(shape) {
    const known = reads.get(shape.id)
    if (known?.text === shape.props.text) return known
    const { title, body } = splitTitle(shape.props.text)
    const fresh = { text: shape.props.text, title, body, words: countWords(body), source: fingerprint(shape.props.text) }
    reads.set(shape.id, fresh)
    return fresh
  }
  function look(shape) {
    const mark = shape.meta?.[MARK] ?? null
    const note = read(shape)
    const levels = levelsFor(note.words)
    // A length the note has become too short for waits on the card until the note grows again.
    const level = levels.find(({ id }) => id === mark?.level) ?? FULL
    const limit = level.limit(note.words)
    const isWanted = level !== FULL
    const isReady = isWanted && typeof mark?.text === "string" && mark.source === note.source
    return { mark, note, levels, level, limit, isWanted, isReady }
  }
  const noteAt = (id) => {
    const shape = editor.getShape(id)
    return shape?.type === "note-card" ? shape : undefined
  }
  // Which length a note is shown at is a way of looking at it, so it stays out of ⌘Z.
  const setMark = (shape, mark) => helpers.updateShapesIfPresent([{ id: shape.id, type: shape.type, meta: { ...shape.meta, [MARK]: mark } }])

  // ── Drawing it on the cards ───────────────────────────────────────────

  function drawButton(el, shape, { level, isReady }, isOffered) {
    let button = el.querySelector(":scope > .note-summary-button")
    if (button === null) {
      button = doc.createElement("button")
      button.type = "button"
      button.className = "note-summary-button"
      button.setAttribute("aria-haspopup", "dialog")
      button.setAttribute("aria-expanded", "false")
      // The press is the button's: it neither drags the card nor opens it for writing.
      for (const type of ["pointerdown", "pointerup", "dblclick"]) button.addEventListener(type, (event) => event.stopPropagation())
      button.addEventListener("click", (event) => {
        event.stopPropagation()
        if (panel?.id === shape.id) closePanel()
        else openPanel(shape.id, button)
      })
      el.append(button)
    }
    const now = jobs.has(shape.id) ? "busy" : isReady ? "summary" : "full"
    const key = `${now} ${level.id}`
    if (button.dataset.key !== key) {
      button.dataset.key = key
      button.dataset.look = now
      button.innerHTML = now === "busy" ? '<span class="note-summary-spinner"></span>' : ICON
      if (now === "summary") button.append(level.label)
      button.setAttribute("aria-label", now === "busy" ? "Summarizing this note" : now === "summary" ? `Summary, ${level.label}. Change length` : "Summarize this note")
    }
    if (button.hidden === isOffered) button.hidden = !isOffered
  }

  function drawCard(el) {
    if (!el.isConnected || !container.contains(el)) return
    const shape = noteAt(el.dataset.shapeId)
    if (shape === undefined) return
    const state = look(shape)
    const originals = [...el.querySelectorAll(ORIGINAL)]
    // Not while the note is being written in or too small to read, nor when it cannot be shorter.
    drawButton(el, shape, state, originals.length > 0 && state.levels.length > 1)
    if (el.hasAttribute("data-note-summary-shown") !== state.isReady) el.toggleAttribute("data-note-summary-shown", state.isReady)
    const kept = new Set()
    if (state.isReady) {
      const key = `${state.level.id} ${fingerprint(state.mark.text)} ${state.note.source}`
      for (const original of originals) {
        let face = original.parentElement.querySelector(":scope > [data-note-summary]")
        if (face === null) {
          face = doc.createElement("div")
          face.dataset.noteSummary = ""
          original.parentElement.append(face)
        }
        kept.add(face)
        // The same class and kind of face, so it has the note's type, margins and scrolling.
        if (face.className !== original.className) face.className = original.className
        if (face.dataset.noteCardPreviewMode !== original.dataset.noteCardPreviewMode) face.dataset.noteCardPreviewMode = original.dataset.noteCardPreviewMode
        if (face.dataset.noteSummary !== key) {
          face.dataset.noteSummary = key
          face.innerHTML = toHtml(`${state.note.title}\n${state.mark.text}`)
        }
      }
    }
    for (const face of el.querySelectorAll("[data-note-summary]")) if (!kept.has(face)) face.remove()
  }
  const cards = () => [...container.querySelectorAll(NOTES)]
  function redraw(id) {
    for (const el of cards()) if (el.dataset.shapeId === id) drawCard(el)
    if (panel?.id === id) panel.update()
  }

  // Runs before the browser paints, so a card that swaps its face never flashes the full text.
  const watcher = new win.MutationObserver((changes) => {
    const touched = new Set()
    for (const { target, addedNodes } of changes) {
      const card = target.closest?.(NOTES)
      if (card) touched.add(card)
      else {
        for (const node of addedNodes) {
          if (node.nodeType !== 1) continue
          if (node.matches(NOTES)) touched.add(node)
          else for (const el of node.querySelectorAll(NOTES)) touched.add(el)
        }
      }
    }
    for (const el of touched) drawCard(el)
  })
  watcher.observe(container, { childList: true, subtree: true })

  // ── Writing summaries ─────────────────────────────────────────────────

  function stopJob(id) {
    jobs.get(id)?.controller.abort()
    jobs.delete(id)
  }

  /** Brings a card's summary up to its chosen length and its current words. */
  async function bringUpToDate(id) {
    const shape = noteAt(id)
    if (shape === undefined || signal.aborted) return
    const { note, level, limit, isWanted, isReady } = look(shape)
    const key = `${note.source}-${level.id}`
    if (jobs.get(id)?.key === key) return
    stopJob(id)
    if (!isWanted || isReady) return redraw(id)

    const job = { key, controller: new AbortController() }
    jobs.set(id, job)
    redraw(id)
    const either = AbortSignal.any([signal, job.controller.signal])
    const entry = `summaries-2/${key}.json`
    try {
      const saved = await temp.get(entry).catch(() => undefined)
      either.throwIfAborted()
      let text = saved?.text
      if (typeof text !== "string") {
        text = await summarize(commands, { body: note.body, limit, isShare: level.isShare === true, signal: either })
        // Only a cache: the summary in use is kept on the card.
        temp.set(entry, { text }).catch(() => {})
      }
      const latest = noteAt(id)
      if (jobs.get(id) !== job || latest === undefined) return
      jobs.delete(id)
      if (look(latest).level === level && read(latest).source === note.source) setMark(latest, { level: level.id, source: note.source, text })
      else later(id)
    } catch (error) {
      if (either.aborted) return
      if (jobs.get(id) === job) jobs.delete(id)
      const latest = noteAt(id)
      // Back to 100%, so that the slider never names a length the card does not show.
      if (latest !== undefined) setMark(latest, null)
      notify("Couldn't summarize that note", { tone: "error", description: `It's shown in full. ${String(error.message).slice(0, 220)}` })
    } finally {
      if (!signal.aborted) redraw(id)
    }
  }
  function cancelLater(id) {
    win.clearTimeout(timers.get(id))
    timers.delete(id)
  }
  /** For a note whose words changed: once they have settled and nobody is writing in it. */
  function later(id) {
    cancelLater(id)
    timers.set(id, win.setTimeout(() => {
      timers.delete(id)
      if (helpers.isEditingShape(id)) later(id)
      else void bringUpToDate(id)
    }, SETTLE_MS))
  }
  function choose(id, level) {
    const shape = noteAt(id)
    if (shape === undefined) return
    const { mark } = look(shape)
    if ((mark?.level ?? FULL.id) !== level.id) setMark(shape, level === FULL ? null : { level: level.id })
    cancelLater(id)
    void bringUpToDate(id)
  }
  const isStale = (shape) => {
    const { isWanted, isReady } = look(shape)
    return isWanted && !isReady && !jobs.has(shape.id)
  }

  const stopListening = editor.store.listen(
    ({ changes }) => {
      const seen = (shape, before) => {
        if (shape.typeName !== "shape" || shape.type !== "note-card") return
        const hasNewWords = before?.props.text !== shape.props.text
        if (!hasNewWords && before?.meta?.[MARK] === shape.meta?.[MARK]) return
        redraw(shape.id)
        if (isStale(shape)) later(shape.id)
        // A summary of the old words is no longer worth finishing.
        else if (hasNewWords && jobs.has(shape.id)) { stopJob(shape.id); later(shape.id); redraw(shape.id) }
      }
      for (const shape of Object.values(changes.added)) seen(shape)
      for (const [before, shape] of Object.values(changes.updated)) seen(shape, before)
      for (const { id } of Object.values(changes.removed)) {
        stopJob(id)
        cancelLater(id)
        reads.delete(id)
        if (panel?.id === id) closePanel()
      }
    },
    { scope: "document" },
  )

  // ── The slider ────────────────────────────────────────────────────────

  let panel = null
  function closePanel() {
    if (panel === null) return
    // Let go of it first: settling redraws the card, which may want it closed as well.
    const closing = panel
    panel = null
    closing.settle()
    closing.button.setAttribute("aria-expanded", "false")
    closing.el.remove()
  }
  function openPanel(id, button) {
    closePanel()
    const el = doc.createElement("div")
    el.className = "note-summary-panel"
    el.popover = "manual"
    el.setAttribute("role", "dialog")
    el.setAttribute("aria-label", "Summary length")
    const slider = doc.createElement("input")
    Object.assign(slider, { type: "range", min: "0", step: "1" })
    slider.setAttribute("aria-label", "Summary length")
    const stops = doc.createElement("div")
    stops.className = "note-summary-stops"
    let levels = []
    let labels = []
    /** The stops for the note as it is now; editing it may add, drop or reorder them. */
    function offer(next) {
      if (next.map(({ id: name }) => name).join() === levels.map(({ id: name }) => name).join()) return
      levels = next
      slider.max = String(levels.length - 1)
      el.style.width = `${Math.max(210, 90 + 72 * (levels.length - 1))}px`
      labels = levels.map((level, at) => {
        const label = doc.createElement("button")
        label.type = "button"
        label.tabIndex = -1
        label.textContent = level.label
        label.style.left = `${(at / (levels.length - 1)) * 100}%`
        label.addEventListener("click", () => { slider.value = String(at); commit(0) })
        return label
      })
      stops.replaceChildren(...labels)
    }
    const status = doc.createElement("div")
    status.className = "note-summary-status"
    status.setAttribute("role", "status")
    el.append(slider, stops, status)

    // Dragging or arrowing past a stop asks for nothing; only the stop it rests on does.
    let waiting = null
    let picked = FULL
    const showStop = () => {
      const at = Number(slider.value)
      labels.forEach((label, i) => label.toggleAttribute("data-on", i === at))
      slider.setAttribute("aria-valuetext", levels[at].label)
    }
    const settle = () => {
      if (waiting === null) return
      win.clearTimeout(waiting)
      waiting = null
      choose(id, picked)
    }
    const commit = (wait) => {
      showStop()
      picked = levels[Number(slider.value)]
      win.clearTimeout(waiting)
      waiting = win.setTimeout(settle, wait)
    }
    slider.addEventListener("input", showStop)
    slider.addEventListener("change", () => commit(350))

    function update() {
      const shape = noteAt(id)
      if (shape === undefined) return
      const { mark, note, levels: now, level, isReady } = look(shape)
      if (now.length === 1) return closePanel()
      if (waiting === null && !slider.matches(":active")) {
        offer(now)
        slider.value = String(levels.indexOf(levels.find(({ id: name }) => name === level.id)))
        showStop()
      }
      status.textContent = jobs.has(id) || timers.has(id)
        ? "Summarizing…"
        : isReady
          ? `${amount(countWords(mark.text))}, from ${note.words.toLocaleString()}`
          : `The full note, ${amount(note.words)}`
    }
    el.addEventListener("keydown", (event) => {
      // The arrows are the slider's, not a nudge for the card.
      event.stopPropagation()
      if (event.key === "Escape") { closePanel(); button.focus({ preventScroll: true }) }
    })

    doc.body.append(el)
    panel = { id, el, button, update, settle }
    button.setAttribute("aria-expanded", "true")
    update()
    el.showPopover()
    const from = button.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    const below = from.bottom + 6
    el.style.left = `${Math.max(8, Math.min(from.right - width, win.innerWidth - width - 8))}px`
    el.style.top = `${below + height > win.innerHeight - 8 ? Math.max(8, from.top - height - 6) : below}px`
    slider.focus({ preventScroll: true })
  }
  const outside = (event) => panel !== null && !panel.el.contains(event.target) && !panel.button.contains(event.target)
  win.addEventListener("pointerdown", (event) => outside(event) && closePanel(), { capture: true, signal })
  win.addEventListener("wheel", (event) => outside(event) && closePanel(), { capture: true, passive: true, signal })
  win.addEventListener("resize", closePanel, { signal })

  // ── Start and stop ────────────────────────────────────────────────────

  for (const el of cards()) drawCard(el)
  for (const shape of editor.store.allRecords()) {
    if (shape.typeName === "shape" && shape.type === "note-card" && shape.meta?.[MARK] && isStale(shape)) later(shape.id)
  }
  signal.addEventListener("abort", () => {
    watcher.disconnect()
    stopListening()
    for (const id of [...jobs.keys()]) stopJob(id)
    for (const timer of timers.values()) win.clearTimeout(timer)
    if (panel !== null) { panel.el.remove(); panel = null }
    for (const el of container.querySelectorAll(".note-summary-button, [data-note-summary]")) el.remove()
    for (const el of container.querySelectorAll("[data-note-summary-shown]")) el.removeAttribute("data-note-summary-shown")
    style.remove()
  })
}
