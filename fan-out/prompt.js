import { HTMLContainer, Rectangle2d, ShapeUtil, T, resizeBox, useValue } from "tldraw"
import { createElement as h, useEffect, useRef, useState } from "react"
import { branchRunOf } from "./menu.js"

export const PROMPT_TYPE = "script-fan-out-prompt"
/** The page keeps the first styles it gets under a name: change this name with the styles. */
const STYLES = `${PROMPT_TYPE}-1.2.0`
export const PROMPT_SIZE = { w: 380, h: 460 }
/** Agent branch's chat card. */
export const CARD = "script-agent-branch-chat"

const CSS = `
.fan-out-prompt { display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
  background: var(--card-background, var(--card, #fff)); color: var(--card-text, var(--card-foreground, #1a1a1a));
  border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: var(--app-corner-radius, var(--radius, 10px));
  font-size: 14px; line-height: 1.45; }
.fan-out-quiet { color: var(--app-secondary-text, var(--muted-foreground, #666)); font-size: 13px; }
.fan-out-top { flex: none; display: flex; justify-content: space-between; gap: 12px; padding: 12px 16px 8px; }
.fan-out-top strong { font-weight: 600; }
.fan-out-list { flex: 1; min-height: 0; overflow: hidden; padding: 0 16px 8px; }
:is([data-card-state="in-use"], [data-card-state="gesture"], [data-card-state="editing"], [data-card-state]:focus-within) .fan-out-list { overflow-y: auto; }
.fan-out-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; }
.fan-out-row input { flex: none; margin: 0; }
.fan-out-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fan-out-row .fan-out-quiet { flex: none; }
.fan-out-ask { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px;
  border-top: 1px solid var(--app-border-color, var(--border, #ddd)); }
.fan-out-ask strong { display: block; font-weight: 600; }
.fan-out-ask button { flex: none; padding: 5px 12px; background: none; color: inherit; font: inherit; font-weight: 500; cursor: pointer;
  border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: 8px; }
.fan-out-row .fan-out-needs { font-weight: 600; color: inherit; }
.fan-out-write { flex: none; padding: 12px; border-top: 1px solid var(--app-border-color, var(--border, #ddd)); display: flex; flex-direction: column; gap: 8px; }
.fan-out-write textarea { resize: none; height: 92px; box-sizing: border-box; padding: 8px 10px; font: inherit; color: inherit;
  background: transparent; border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: 8px; }
.fan-out-write button { padding: 8px 14px; border: 0; border-radius: 8px; font: inherit; font-weight: 500; cursor: pointer;
  background: var(--main-button-background, var(--primary, #1a1a1a)); color: var(--main-button-text, var(--primary-foreground, #fff)); }
.fan-out-write button:disabled { opacity: 0.45; cursor: default; }
`

function stateOf({ turnId, messages, isWaiting, isElsewhere, queue }) {
  if (isWaiting) return "Needs you"
  if (turnId !== "") return queue?.length ? `Working, ${queue.length} next` : "Working"
  if (isElsewhere) return "In a terminal"
  return messages.at(-1)?.from === "agent" ? "Done" : "Ready"
}

/** Unsent words outlive a card that leaves the view. */
const drafts = new Map()

function Prompt({ shape, editor }) {
  const { branches } = shape.props
  const [draft, setDraftState] = useState(() => drafts.get(shape.id) ?? "")
  const setDraft = (text) => {
    drafts.set(shape.id, text)
    setDraftState(text)
  }
  const field = useRef(null)
  // A branch the person deleted is out of the fan, and back in it after an undo.
  const cards = useValue("branches", () => branches.flatMap(({ id, isOn }) => {
    const card = editor.getShape(id)
    return card?.type === CARD ? [{ id, isOn, props: card.props }] : []
  }), [branches, editor])
  const on = cards.filter((card) => card.isOn)
  const done = on.filter((card) => stateOf(card.props) === "Done").length
  const isStarted = cards.some((card) => card.props.messages.length > 0)
  // Every branch that waits for the person counts, ticked or not: it does nothing until they look.
  const waiting = cards.filter((card) => card.props.isWaiting)

  useEffect(() => {
    if (editor.getOnlySelectedShapeId() === shape.id) field.current?.focus({ preventScroll: true })
  }, [])

  const hold = (event) => event.stopPropagation()
  const tick = (id, isOn) => editor.updateShape({ id: shape.id, type: PROMPT_TYPE, props: { branches: branches.map((each) => (each.id === id ? { id, isOn } : each)) } })
  const showNext = () => {
    const selected = waiting.findIndex((card) => card.id === editor.getOnlySelectedShapeId())
    const { id } = waiting[(selected + 1) % waiting.length]
    editor.select(id)
    editor.zoomToBounds(editor.getShapePageBounds(id), { targetZoom: 1, inset: 60, animation: { duration: 420 } })
  }
  const run = () => branchRunOf(editor.getContainer())
  const send = () => {
    const text = draft.trim()
    if (text === "" || on.length === 0 || run() === null) return
    setDraft("")
    for (const { id } of on) void run().send(id, text)
  }

  return h(HTMLContainer, { className: "fan-out-prompt", style: { width: shape.props.w, height: shape.props.h, pointerEvents: "all" } },
    h("style", { href: STYLES, precedence: "default" }, CSS),
    h("div", { className: "fan-out-top" },
      h("strong", null, on.length === cards.length ? `Ask all ${cards.length}` : `Ask ${on.length} of ${cards.length}`),
      isStarted && h("span", { className: "fan-out-quiet", role: "status" }, `${done} of ${on.length} done`)),
    h("div", { className: "fan-out-list" }, cards.map(({ id, isOn, props }) =>
      h("label", { key: id, className: "fan-out-row", onPointerDown: hold },
        h("input", { type: "checkbox", checked: isOn, onChange: (event) => tick(id, event.currentTarget.checked) }),
        h("span", { className: "fan-out-name", title: props.quote }, props.quote.split("\n")[0]),
        h("span", { className: `fan-out-quiet${props.isWaiting ? " fan-out-needs" : ""}` }, stateOf(props))))),
    waiting.length > 0 && h("div", { className: "fan-out-ask", role: "status" },
      h("div", null,
        h("strong", null, waiting.length === 1 ? "1 branch needs you" : `${waiting.length} branches need you`),
        h("span", { className: "fan-out-quiet" }, waiting.length === 1 ? "It has stopped until you answer." : "They have stopped until you answer.")),
      h("button", { type: "button", onPointerDown: hold, onClick: showNext }, waiting.length === 1 ? "Show" : "Show next")),
    h("div", { className: "fan-out-write" },
      h("textarea", {
        ref: field, value: draft, "aria-label": "Message the ticked branches",
        placeholder: "Write once for every ticked branch",
        onPointerDown: hold,
        onChange: (event) => setDraft(event.currentTarget.value),
        onKeyDownCapture: (event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          editor.getContainer().focus()
        },
        onKeyDown: (event) => {
          event.stopPropagation()
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          send()
        },
      }),
      h("button", { type: "button", onPointerDown: hold, onClick: send, disabled: draft.trim() === "" || on.length === 0 }, `Send to ${on.length}`)))
}

export class FanOutPromptUtil extends ShapeUtil {
  static type = PROMPT_TYPE
  static props = {
    w: T.number, h: T.number, title: T.string,
    branches: T.arrayOf(T.object({ id: T.string, isOn: T.boolean })),
    // Unused since 1.2.0: cards saved before it hold one.
    repo: T.any.optional(),
  }
  getDefaultProps() { return { ...PROMPT_SIZE, title: "a chat", branches: [] } }
  getGeometry(shape) { return new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true }) }
  getIndicatorPath(shape) { const path = new Path2D(); path.roundRect(0, 0, shape.props.w, shape.props.h, 10); return path }
  canResize() { return true }
  onResize(shape, info) { return resizeBox(shape, info, { minWidth: 300, minHeight: 340 }) }
  getText(shape) { return `Fan-out of ${shape.props.title}: one box that writes to ${shape.props.branches.length} branches` }
  component(shape) { return h(Prompt, { shape, editor: this.editor }) }
}
