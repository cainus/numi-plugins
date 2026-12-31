/**
 * Select text in a Claude Code chat and press Branch: a second chat opens beside it on the
 * canvas, starting from a copy of the whole conversation, so it knows everything the first
 * one does and the first one stays as it was. To copy the conversation it runs a small
 * program on this computer (~/.config/agent-branch/fork.mjs), which asks the app which
 * session the chat runs in and writes the copy among Claude Code's own sessions.
 */
import { createShapeId } from "tldraw"
import { AgentBranchChatUtil, TYPE } from "./card.js"
import { runs, setNote } from "./live.js"
import { offerBranch } from "./menu.js"

export const sdk = "1.16"

export const config = {
  shapeUtils: [AgentBranchChatUtil],
  dataflow: { [TYPE]: { kind: "unavailable", reason: "The conversation lives on the card." } },
}

const KIND = "claude-code"
const FORK = "~/.config/agent-branch/fork.mjs"
const SIZE = { w: 520, h: 560 }

export default function agentBranch(ctx) {
  const { commands, editor, helpers, notify, signal, spaceId, temp } = ctx
  const wait = (ms) => new Promise((next) => setTimeout(next, ms))
  const cardOf = (shapeId) => {
    const shape = editor.getShape(shapeId)
    return shape?.type === TYPE ? shape : null
  }
  const update = (shapeId, props) => helpers.updateShapesIfPresent([{ id: shapeId, type: TYPE, props }])
  const say = (shapeId, message, props = {}) => {
    const card = cardOf(shapeId)
    if (card !== null) update(shapeId, { ...props, messages: [...card.props.messages, message] })
  }
  /** One coding-agent call: its result, or an error with the app's own reason. */
  async function ask(command, input) {
    const answer = await commands.execute(command, input)
    if (!answer.ok) throw new Error(answer.error ?? `${command} was refused`)
    return answer.result
  }
  const attachmentOf = async (branchId) =>
    (await ask("coding-agent.list-attachments", {})).attachments.find(
      (each) => each.kind === KIND && each.codingAgentSessionId === branchId && each.status !== "ended",
    ) ?? null

  // ── Making a branch ───────────────────────────────────────────────────

  // Every copy uses the same request file, so they are made one at a time.
  let running = Promise.resolve()
  /** A program that has answered may still be closing, and cannot be started again until it has. */
  async function hasEnded() {
    for (let i = 0; i < 40; i += 1) {
      const { result } = await commands.execute("process.describe", { processName: "fork" })
      const phase = result?.processes?.find((each) => each.processName === "fork")?.phase
      if (phase !== "running" && phase !== "starting") return
      await wait(50)
    }
  }
  function copySession(request) {
    const next = running.then(async () => {
      const requestId = crypto.randomUUID()
      await temp.set("request.json", { requestId, ...request })
      await ask("process.start", { processName: "fork", program: { kind: "node", script: FORK, args: [] } })
      for (let i = 0; i < 480 && !signal.aborted; i += 1) {
        const result = await temp.get("result.json").catch(() => undefined)
        if (result?.requestId === requestId) {
          if (!result.ok) throw new Error(result.error)
          await hasEnded()
          return result
        }
        await wait(250)
      }
      throw new Error("Copying the conversation took too long.")
    })
    running = next.catch(() => {})
    return next
  }

  async function placeCard({ agentSessionId, title, quote }) {
    const source = editor.getCurrentPageShapes().find((shape) => shape.type === "agent-session-marker" && shape.props.sessionId === agentSessionId)
    const found = await commands.execute("canvas.find-free-area", {
      size: SIZE,
      ...(source ? { nearShapeId: source.id, placement: { side: "right", align: "start", sideOffset: 80 } } : {}),
    })
    const center = editor.getViewportPageBounds().center
    const area = (found.ok ? found.result.result?.areas[0] : null) ?? { x: center.x - SIZE.w / 2, y: center.y - SIZE.h / 2 }
    const id = createShapeId()
    editor.createShape({ id, type: TYPE, x: area.x, y: area.y, props: { ...SIZE, title, quote } })
    if (source) helpers.createArrowBetweenShapes(source.id, id)
    editor.select(id)
    editor.centerOnPoint({ x: area.x + SIZE.w / 2, y: area.y + SIZE.h / 2 }, { animation: { duration: 420 } })
    return id
  }

  async function branch(picked) {
    let shapeId = null
    try {
      // Asked first, while the press is fresh: the app then offers its permission.
      await ask("coding-agent.list-attachments", {})
      const { branchId } = await copySession({ agentSessionId: picked.agentSessionId, title: `Branch of ${picked.title}`.slice(0, 120) })
      if (signal.aborted) return
      shapeId = await placeCard(picked)
      update(shapeId, { branchId })
    } catch (error) {
      if (!signal.aborted) notify("Couldn't branch this chat", { tone: "error", description: String(error.message).slice(0, 300) })
    }
  }

  // ── Talking in a branch ───────────────────────────────────────────────

  /** Branches the person stopped before their message went out. */
  const stopped = new Set()
  /** Finished branches keep an agent ready; one of them gives its place to a branch that waits. */
  async function freeOne() {
    const idle = new Set(editor.getCurrentPageShapes().filter((shape) => shape.type === TYPE && shape.props.turnId === "").map((shape) => shape.props.branchId))
    const { attachments } = await ask("coding-agent.list-attachments", {})
    const spare = attachments.find((each) => each.kind === KIND && each.status === "idle" && idle.has(each.codingAgentSessionId))
    if (spare) await ask("coding-agent.detach", { kind: KIND, codingAgentSessionId: spare.codingAgentSessionId })
  }
  async function connect(shapeId, branchId) {
    if ((await attachmentOf(branchId)) !== null) return
    let reason = ""
    // A session copied a moment ago may not be in the app's list yet.
    for (let i = 0; i < 6 && !signal.aborted && !stopped.has(shapeId); i += 1) {
      const answer = await ask("coding-agent.attach", { kind: KIND, codingAgentSessionId: branchId, spaceId })
      if (answer.outcome === "attached") return
      if (answer.outcome === "at-capacity") {
        setNote(shapeId, "Waiting for another agent to finish…")
        await freeOne().catch(() => {})
        await wait(2000)
        i -= 1
        continue
      }
      reason = {
        "live-elsewhere": "This branch is open in another program, such as a terminal. Close it there first.",
        "liveness-unknown": "The app could not tell whether this branch is open elsewhere.",
      }[answer.outcome] ?? answer.detail
      if (answer.outcome !== "failed") break
      await wait(1000)
    }
    if (!stopped.has(shapeId)) throw new Error(reason)
  }

  const watched = new Set()
  /** Follows a turn to its end and puts the reply on the card. */
  async function follow(shapeId, turnId) {
    if (watched.has(turnId)) return
    watched.add(turnId)
    let missing = 0
    try {
      while (!signal.aborted) {
        const card = cardOf(shapeId)
        if (card === null || card.props.turnId !== turnId) return
        const attachment = await attachmentOf(card.props.branchId).catch(() => null)
        const turn = attachment?.turn
        if (turn?.id === turnId && turn.status !== "working") {
          const text = turn.text?.trim() || turn.detail || (turn.status === "cancelled" ? "Stopped." : "The agent finished without a reply.")
          say(shapeId, { id: turnId, from: "agent", text }, { turnId: "" })
          return
        }
        missing = turn?.id === turnId ? 0 : missing + 1
        if (missing > 20) {
          say(shapeId, { id: turnId, from: "agent", text: "The connection to this turn was lost. Write again to carry on." }, { turnId: "" })
          return
        }
        const waiting = attachment?.pendingPermission?.title ?? attachment?.pendingQuestions?.[0]?.message
        setNote(shapeId, waiting ? `The agent asks: ${waiting}` : "Working…")
        if ((card.props.isWaiting ?? false) !== Boolean(waiting)) update(shapeId, { isWaiting: Boolean(waiting) })
        await wait(1000)
      }
    } finally {
      watched.delete(turnId)
      setNote(shapeId, null)
      if (cardOf(shapeId)?.props.isWaiting) update(shapeId, { isWaiting: false })
    }
  }

  /** Ends the turn here and copies the command that carries the chat on in a terminal. */
  async function moveToTerminal(shapeId) {
    const { branchId, turnId } = cardOf(shapeId).props
    try {
      const cwd = (await attachmentOf(branchId))?.cwd
      if (!cwd) throw new Error("The agent is not running any more.")
      await navigator.clipboard.writeText(`cd '${cwd.replaceAll("'", "'\\''")}' && claude --resume ${branchId} 'Carry on where you were stopped.'`)
      say(shapeId, { id: turnId, from: "agent", text: "Stopped here. The command to carry on is copied: paste it in a terminal, where the agent picks up where it was. Quit it there before you write here again." }, { turnId: "", queue: [], isElsewhere: true })
      const session = { kind: KIND, codingAgentSessionId: branchId }
      await ask("coding-agent.cancel-turn", session).catch(() => {})
      await ask("coding-agent.detach", session)
    } catch (error) {
      notify("Couldn't move this chat to a terminal", { tone: "error", description: String(error.message).slice(0, 300) })
    }
  }

  /** Sends a message, or keeps it until the branch has finished the one before. */
  async function send(shapeId, text) {
    const card = cardOf(shapeId)
    if (card === null || card.props.branchId === "") return
    if (card.props.turnId !== "") return update(shapeId, { queue: [...(card.props.queue ?? []), text] })
    await sendNow(shapeId, text)
    const next = cardOf(shapeId)
    if (signal.aborted || next === null || next.props.turnId !== "" || !next.props.queue?.length) return
    const [first, ...queue] = next.props.queue
    update(shapeId, { queue })
    await send(shapeId, first)
  }
  async function sendNow(shapeId, text) {
    const { branchId, quote, messages } = cardOf(shapeId).props
    const turnId = crypto.randomUUID()
    say(shapeId, { id: `${turnId}-person`, from: "person", text }, { turnId, isElsewhere: false })
    setNote(shapeId, "Working…")
    // The copy holds the conversation, but not which words were selected.
    const isFirst = !messages.some((each) => each.from === "agent")
    const prompt = isFirst
      ? `This is a branch of our conversation. I selected this passage from it:\n\n${quote.replace(/^/gm, "> ")}\n\n${text}`
      : text
    stopped.delete(shapeId)
    try {
      await connect(shapeId, branchId)
      if (stopped.has(shapeId)) return update(shapeId, { turnId: "" })
      const { accepted } = await ask("coding-agent.prompt", { kind: KIND, codingAgentSessionId: branchId, text: prompt, turnId })
      if (!accepted) throw new Error("The agent did not take the message.")
      await follow(shapeId, turnId)
    } catch (error) {
      if (signal.aborted) return
      setNote(shapeId, null)
      update(shapeId, { turnId: "", queue: [] })
      notify("The message was not sent", { tone: "error", description: String(error.message).slice(0, 300) })
    }
  }

  async function stop(shapeId) {
    const card = cardOf(shapeId)
    if (card === null) return
    stopped.add(shapeId)
    update(shapeId, { queue: [] })
    if ((await attachmentOf(card.props.branchId).catch(() => null)) === null) return
    await ask("coding-agent.cancel-turn", { kind: KIND, codingAgentSessionId: card.props.branchId }).catch((error) =>
      notify("Couldn't stop the agent", { tone: "error", description: String(error.message).slice(0, 300) }))
  }

  // ── Start and stop ────────────────────────────────────────────────────

  const self = { send, stop, moveToTerminal }
  const container = editor.getContainer()
  runs.set(container, self)
  signal.addEventListener("abort", () => {
    if (runs.get(container) === self) runs.delete(container)
  })
  offerBranch({ editor, signal, send, onBranch: (picked) => void branch(picked) })
  // Turns that were running when the space closed or the plugin changed.
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type === TYPE && shape.props.turnId !== "") void follow(shape.id, shape.props.turnId)
  }
}
