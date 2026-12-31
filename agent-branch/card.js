import { HTMLContainer, Rectangle2d, ShapeUtil, T, resizeBox } from "tldraw"
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from "react"
import { drafts, runs, useNote } from "./live.js"
import { markdown } from "./markdown.js"

export const TYPE = "script-agent-branch-chat"
/** The page keeps the first styles it gets under a name: change this name with the styles. */
const STYLES = `${TYPE}-1.2.0`

const CSS = `
.agent-branch { display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
  background: var(--card-background, var(--card, #fff)); color: var(--card-text, var(--card-foreground, #1a1a1a));
  border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: var(--app-corner-radius, var(--radius, 10px));
  font-size: 14px; line-height: 1.5; }
.agent-branch-top { flex: none; padding: 12px 16px 10px; border-bottom: 1px solid var(--app-border-color, var(--border, #ddd)); }
.agent-branch-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.agent-branch-quiet { color: var(--app-secondary-text, var(--muted-foreground, #666)); }
.agent-branch-quote { margin-top: 6px; padding-left: 10px; border-left: 2px solid currentColor; font-size: 13px;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.agent-branch-messages { flex: 1; min-height: 0; padding: 14px 16px; overflow: hidden; display: flex; flex-direction: column; gap: 12px; }
:is([data-card-state="in-use"], [data-card-state="gesture"], [data-card-state="editing"], [data-card-state]:focus-within) .agent-branch-messages { overflow-y: auto; }
.agent-branch-messages > * { flex: none; min-width: 0; overflow-wrap: anywhere; }
.agent-branch-person { align-self: flex-end; max-width: 85%; padding: 7px 12px; white-space: pre-wrap;
  background: var(--app-subtle-background, var(--muted, #f2f2f2)); border-radius: var(--app-corner-radius, var(--radius, 10px)); }
.agent-branch .agent-branch-text, .agent-branch .agent-branch-text * { user-select: text; -webkit-user-select: text; cursor: text; }
.agent-branch-agent p { margin: 0 0 8px; }
.agent-branch-agent code, .agent-branch-agent pre { font-family: ui-monospace, monospace; font-size: 12.5px; }
.agent-branch-agent pre { margin: 0 0 8px; padding: 8px 10px; white-space: pre-wrap; border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: 6px; }
.agent-branch-item { display: flex; gap: 8px; margin-bottom: 4px; }
.agent-branch-item > :first-child { flex: none; }
.agent-branch-ask { padding: 8px 12px; border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: 8px; }
.agent-branch-link { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
.agent-branch-write { flex: none; display: flex; gap: 8px; align-items: flex-end; padding: 10px 12px; border-top: 1px solid var(--app-border-color, var(--border, #ddd)); }
.agent-branch-write textarea { flex: 1; resize: none; height: 56px; box-sizing: border-box; padding: 7px 10px; font: inherit; color: inherit;
  background: transparent; border: 1px solid var(--app-border-color, var(--border, #ddd)); border-radius: 8px; }
.agent-branch-write button { padding: 7px 14px; border: 0; border-radius: 8px; font: inherit; font-weight: 500; cursor: pointer;
  background: var(--main-button-background, var(--primary, #1a1a1a)); color: var(--main-button-text, var(--primary-foreground, #fff)); }
.agent-branch-write button:disabled { opacity: 0.45; cursor: default; }
`

function Card({ shape, editor }) {
  const { title, quote, branchId, messages, turnId, queue = [], isWaiting = false } = shape.props
  const note = useNote(shape.id)
  const [draft, setDraftState] = useState(() => drafts.get(shape.id) ?? "")
  const setDraft = (text) => {
    drafts.set(shape.id, text)
    setDraftState(text)
  }
  const list = useRef(null)
  const field = useRef(null)
  const isBusy = turnId !== ""
  const isReady = branchId !== ""
  const run = () => runs.get(editor.getContainer())
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [messages.length, note])
  // A branch that has just opened is ready to be written in.
  useEffect(() => {
    if (isReady && messages.length === 0 && editor.getOnlySelectedShapeId() === shape.id) field.current?.focus({ preventScroll: true })
  }, [isReady])

  const send = () => {
    const text = draft.trim()
    if (text === "" || isBusy || !isReady || run() === undefined) return
    setDraft("")
    void run().send(shape.id, text)
  }
  const hold = (event) => event.stopPropagation()
  // Text to select: the canvas would move the card on a drag, and copy the whole card on ⌘C.
  const readable = { onPointerDown: hold, onCopy: (event) => { if (!getSelection().isCollapsed) hold(event) } }
  const link = (text, onClick) => h("button", { type: "button", className: "agent-branch-link", onPointerDown: hold, onClick }, text)
  return h(HTMLContainer, { className: "agent-branch", style: { width: shape.props.w, height: shape.props.h, pointerEvents: "all" } },
    h("style", { href: STYLES, precedence: "default" }, CSS),
    h("div", { className: "agent-branch-top" },
      h("div", { className: "agent-branch-title" }, `Branch of ${title}`),
      h("div", { className: "agent-branch-quote agent-branch-quiet agent-branch-text", ...readable }, quote)),
    h("div", { className: "agent-branch-messages", ref: list },
      messages.length === 0 && note === null && isReady &&
        h("div", { className: "agent-branch-quiet" }, "This chat remembers everything the original said up to here. What you write stays in this branch."),
      messages.map((message) => message.from === "person"
        ? h("div", { key: message.id, className: "agent-branch-person agent-branch-text", ...readable }, message.text)
        : h("div", { key: message.id, className: "agent-branch-agent agent-branch-text", ...readable }, markdown(message.text))),
      note !== null && h("div", { className: "agent-branch-quiet agent-branch-text", role: "status", ...readable }, note),
      isWaiting && h("div", { className: "agent-branch-ask" },
        "This card can't answer for you. Carry on in a terminal, where Claude Code asks you itself. ",
        link("Copy command and stop here", () => void run()?.moveToTerminal(shape.id))),
      queue.length > 0 && h("div", { className: "agent-branch-quiet" }, `Next: ${queue.join(" · ")}`)),
    h("div", { className: "agent-branch-write" },
      h("textarea", {
        ref: field, value: draft, "aria-label": "Message this branch", disabled: !isReady,
        placeholder: "Ask about the selected text",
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
      isBusy
        ? h("button", { type: "button", onPointerDown: hold, onClick: () => void run()?.stop(shape.id) }, "Stop")
        : h("button", { type: "button", onPointerDown: hold, onClick: send, disabled: !isReady || draft.trim() === "" }, "Send")))
}

export class AgentBranchChatUtil extends ShapeUtil {
  static type = TYPE
  static props = {
    w: T.number, h: T.number, title: T.string, quote: T.string,
    // The Claude Code session of this branch, and the turn it is working on; "" for none.
    branchId: T.string, turnId: T.string,
    messages: T.arrayOf(T.object({ id: T.string, from: T.literalEnum("person", "agent"), text: T.string })),
    // Messages that wait for the turn to end, and whether the agent waits for the person.
    queue: T.arrayOf(T.string).optional(), isWaiting: T.boolean.optional(),
    // Carried on in a terminal since the last message here.
    isElsewhere: T.boolean.optional(),
    // Unused since 1.2.0: cards saved before it may hold one.
    place: T.any.optional(),
  }
  getDefaultProps() { return { w: 520, h: 560, title: "a chat", quote: "", branchId: "", turnId: "", messages: [] } }
  getGeometry(shape) { return new Rectangle2d({ width: shape.props.w, height: shape.props.h, isFilled: true }) }
  getIndicatorPath(shape) { const path = new Path2D(); path.roundRect(0, 0, shape.props.w, shape.props.h, 10); return path }
  canResize() { return true }
  onResize(shape, info) { return resizeBox(shape, info, { minWidth: 320, minHeight: 300 }) }
  getText(shape) {
    const { title, quote, messages } = shape.props
    return [`Branch of ${title}`, `> ${quote}`, ...messages.map((each) => `${each.from}: ${each.text}`)].join("\n")
  }
  component(shape) { return h(Card, { shape, editor: this.editor }) }
}
