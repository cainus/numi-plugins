// Adds Branch to the popover the app shows over selected chat text.
const CHAT = "[data-chat-transcript-session-id]"
const APP_MENU = "[role='toolbar'][aria-label='Selection']"
/** Frames to give the app's popover to appear. */
const WAIT = 30
const MAX_QUOTE = 4000

/** One entry per open space. Chat outside every canvas belongs to the space last used. */
const runs = (globalThis[Symbol.for("agent-branch.runs")] ??= { all: new Set(), active: null })

/** `send(shapeId, text)` lets the Fan-out plugin write to the branches of this space. */
export function offerBranch({ editor, signal, onBranch, send }) {
  const container = editor.getContainer()
  const doc = container.ownerDocument
  const win = doc.defaultView
  const self = { container, send }
  let button = null
  let joined = null
  let offer = 0

  const style = doc.createElement("style")
  style.textContent = `
.agent-branch-button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; flex-shrink: 0; padding: 0 8px; cursor: pointer; white-space: nowrap; user-select: none; }
.agent-branch-button:hover, .agent-branch-button:focus-visible { background: color-mix(in srgb, currentColor 9%, transparent); }`
  doc.head.append(style)

  function withdraw() {
    offer += 1
    button?.remove()
    button = null
    joined?.style.removeProperty("margin-left")
    joined = null
  }
  /**
   * The app placed its popover without counting on more buttons. Moved by its margin, since other
   * plugins set and clear its translate, some of them in the middle of a press.
   */
  function fit(bar, chat) {
    const over = bar.getBoundingClientRect().right - (Math.min(win.innerWidth, chat.getBoundingClientRect().right) - 8)
    if (over > 0) bar.style.marginLeft = `${(parseFloat(bar.style.marginLeft) || 0) - over}px`
  }
  function readSelection() {
    const selection = doc.getSelection()
    if (selection === null || selection.isCollapsed || selection.rangeCount !== 1) return null
    const from = selection.getRangeAt(0).startContainer
    const chat = (from.nodeType === 1 ? from : from.parentElement)?.closest(CHAT) ?? null
    if (chat === null) return null
    const canvas = chat.closest(".tl-container")
    if (canvas === null ? runs.active !== self : canvas !== container) return null
    const quote = selection.toString().trim().slice(0, MAX_QUOTE)
    if (quote === "") return null
    return { chat, quote, agentSessionId: chat.dataset.chatTranscriptSessionId, title: chat.dataset.chatTranscriptSessionTitle || "a chat" }
  }
  function join(bar, picked) {
    button = doc.createElement("button")
    button.type = "button"
    button.className = "agent-branch-button"
    button.textContent = "Branch"
    button.title = "Carry on in a new chat that remembers this one"
    const beside = bar.querySelector("button")
    if (beside !== null) {
      const { height, borderRadius, fontFamily, fontSize, fontWeight, color } = win.getComputedStyle(beside)
      Object.assign(button.style, { height, borderRadius, fontFamily, fontSize, fontWeight, color })
    }
    const mine = button
    let isDown = false
    const press = () => {
      if (button !== mine) return
      withdraw()
      doc.getSelection()?.removeAllRanges()
      // The chat looks at the selection again only when the mouse is let go.
      picked.chat.dispatchEvent(new win.MouseEvent("mouseup"))
      onBranch(picked)
    }
    // Other plugins take their buttons out of the popover when the mouse goes down, which can move
    // this one from under it. Capturing the pointer brings the release here all the same.
    mine.addEventListener("pointerdown", (event) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.button !== 0) return
      isDown = true
      mine.setPointerCapture(event.pointerId)
    })
    mine.addEventListener("mousedown", (event) => event.preventDefault())
    mine.addEventListener("pointerup", () => isDown && press())
    mine.addEventListener("pointercancel", () => { isDown = false })
    mine.addEventListener("click", (event) => event.detail === 0 && press())
    bar.append(mine)
    joined = bar
    fit(bar, picked.chat)
    // Once more when the other plugins have added theirs.
    win.requestAnimationFrame(() => button === mine && fit(bar, picked.chat))
  }
  function offerSoon() {
    withdraw()
    const mine = offer
    let frames = 0
    const attempt = () => {
      if (signal.aborted || mine !== offer) return
      const picked = readSelection()
      if (picked === null) return
      const bar = picked.chat.querySelector(APP_MENU)
      if (bar !== null) join(bar, picked)
      else if ((frames += 1) < WAIT) win.requestAnimationFrame(attempt)
    }
    win.requestAnimationFrame(attempt)
  }

  const on = (target, type, handler) => target.addEventListener(type, handler, { capture: true, signal })
  // A press on the popover is not a new selection; taking this button out then would move the others.
  const isOnMenu = (event) => event.target.closest?.(APP_MENU) != null
  on(win, "pointerdown", (event) => {
    if (isOnMenu(event)) return
    withdraw()
    const canvas = event.target.closest?.(".tl-container") ?? null
    if (canvas !== null) runs.active = [...runs.all].find((each) => each.container === canvas) ?? runs.active
  })
  on(win, "pointerup", (event) => {
    if (event.button === 0 && !isOnMenu(event)) offerSoon()
  })
  on(win, "keyup", (event) => {
    if (event.shiftKey && event.key.startsWith("Arrow")) offerSoon()
  })
  on(doc, "selectionchange", () => {
    if (doc.getSelection()?.isCollapsed !== false) withdraw()
  })

  runs.all.add(self)
  if (runs.active === null || editor.getInstanceState().isFocused) runs.active = self
  signal.addEventListener("abort", () => {
    withdraw()
    style.remove()
    runs.all.delete(self)
    if (runs.active === self) runs.active = [...runs.all][0] ?? null
  })
}
