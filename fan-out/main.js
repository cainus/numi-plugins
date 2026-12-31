/**
 * Select a list in a Claude Code chat and press Fan-out: one branch of the chat opens for each
 * thing in the list, side by side on the canvas, each starting from a copy of the whole
 * conversation. One card in front of them writes to all of them, or to the ones you tick; each
 * branch also has its own box. When the chat works in a git repository, that card can ask for a
 * worktree for each branch, which Agent branch makes with your first message. The branches are cards of the Agent branch plugin, which must be on in the same
 * space. To copy the conversation it runs Agent branch's small program on this computer
 * (~/.config/agent-branch/fork.mjs). Nothing is sent to an agent until you write.
 */
import { createShapeId } from "tldraw"
import { CARD, FanOutPromptUtil, PROMPT_SIZE, PROMPT_TYPE } from "./prompt.js"
import { branchRunOf, offerFanOut } from "./menu.js"

export const sdk = "1.16"

export const config = {
  shapeUtils: [FanOutPromptUtil],
  dataflow: { [PROMPT_TYPE]: { kind: "unavailable", reason: "It only writes to the branches beside it." } },
}

const PROGRAM = { kind: "node", script: "~/.config/agent-branch/fork.mjs", args: [] }
const SIZE = { w: 520, h: 560 }
const GAP = 40
const ROWS = 4
/** Room for the arrows between the prompt card and the branches. */
const REACH = 120
const MOST = 20

export default function fanOut(ctx) {
  const { commands, editor, helpers, notify, signal, temp } = ctx
  const wait = (ms) => new Promise((next) => setTimeout(next, ms))
  const fail = (reason) => notify("Couldn't fan out this chat", { tone: "error", description: String(reason).slice(0, 300) })

  /** Copies the conversation once for each title: the new sessions' ids, in the same order, and the repository. */
  async function copySessions(agentSessionId, titles) {
    const requestId = crypto.randomUUID()
    await temp.set("request.json", { requestId, agentSessionId, titles })
    const started = await commands.execute("process.start", { processName: "fork", program: PROGRAM })
    if (!started.ok) throw new Error(started.error ?? "The program that copies the conversation was not started.")
    for (let i = 0; i < 240 && !signal.aborted; i += 1) {
      const result = await temp.get("result.json").catch(() => undefined)
      if (result?.requestId === requestId) {
        if (!result.ok) throw new Error(result.error)
        return result
      }
      await wait(250)
    }
    throw new Error("Copying the conversation took too long.")
  }

  async function placeCards({ agentSessionId, title, things }, { branchIds, repo }) {
    const source = editor.getCurrentPageShapes().find((shape) => shape.type === "agent-session-marker" && shape.props.sessionId === agentSessionId)
    const rows = Math.min(things.length, ROWS)
    const columns = Math.ceil(things.length / rows)
    const lead = PROMPT_SIZE.w + REACH
    const size = { w: lead + columns * (SIZE.w + GAP) - GAP, h: rows * (SIZE.h + GAP) - GAP }
    const found = await commands.execute("canvas.find-free-area", {
      size,
      ...(source ? { nearShapeId: source.id, placement: { side: "right", align: "center", sideOffset: 120 } } : {}),
    })
    if (signal.aborted) return
    const center = editor.getViewportPageBounds().center
    const area = (found.ok ? found.result.result?.areas[0] : null) ?? { x: center.x - size.w / 2, y: center.y - size.h / 2 }
    // One undo takes the whole fan away.
    editor.markHistoryStoppingPoint("fan-out")
    const ids = things.map((quote, i) => {
      const id = createShapeId()
      const x = area.x + lead + Math.floor(i / rows) * (SIZE.w + GAP)
      const y = area.y + (i % rows) * (SIZE.h + GAP)
      editor.createShape({ id, type: CARD, x, y, props: { ...SIZE, title, quote, branchId: branchIds[i] } })
      return id
    })
    const prompt = { x: area.x, y: area.y + (size.h - PROMPT_SIZE.h) / 2 }
    const promptId = createShapeId()
    editor.createShape({ id: promptId, type: PROMPT_TYPE, ...prompt, props: { ...PROMPT_SIZE, title, branches: ids.map((id) => ({ id, isOn: true })), repo } })
    if (source) helpers.createArrowBetweenShapes(source.id, promptId)
    // Only to the first column, and from edge to edge: the canvas keeps arrows above the cards.
    for (const id of ids.slice(0, rows)) {
      const arrowId = helpers.createArrowBetweenShapes(promptId, id)
      if (arrowId === null) continue
      editor.updateBindings(editor.getBindingsFromShape(arrowId, "arrow").map((binding) => ({
        ...binding, props: { ...binding.props, isPrecise: true, normalizedAnchor: { x: binding.props.terminal === "start" ? 1 : 0, y: 0.5 } },
      })))
    }
    editor.select(promptId)
    // A big fan does not fit the view at a size one can write in: then show the card and what is next to it.
    const view = editor.getViewportScreenBounds()
    const fits = Math.min(view.w / size.w, view.h / size.h) >= 0.6
    const target = fits ? { ...area, ...size } : { x: prompt.x, y: prompt.y - 60, w: lead + SIZE.w, h: PROMPT_SIZE.h + 120 }
    editor.zoomToBounds(target, { targetZoom: 1, inset: 40, animation: { duration: 420 } })
  }

  let isBusy = false
  async function open(picked) {
    const { things, title, agentSessionId } = picked
    if (isBusy) return fail("The last fan-out is still opening.")
    if (branchRunOf(editor.getContainer()) === null) return fail("Turn on the Agent branch plugin in this space first: its cards hold the branches.")
    if (things.length > MOST) return fail(`That is ${things.length} things. Select ${MOST} or fewer.`)
    isBusy = true
    try {
      const titles = things.map((thing) => `${thing.split("\n")[0].slice(0, 60)} · branch of ${title}`.slice(0, 120))
      const made = await copySessions(agentSessionId, titles)
      if (!signal.aborted) await placeCards(picked, made)
    } catch (error) {
      if (!signal.aborted) fail(error.message)
    } finally {
      isBusy = false
    }
  }

  offerFanOut({ editor, signal, onFanOut: (picked) => void open(picked) })
}
