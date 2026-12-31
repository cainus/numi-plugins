// Copies a Claude Code session into new ones, for the Numi Cube plugins agent-branch and fan-out.
// Reads  $PLUGIN_TEMP_DIR/request.json  { requestId, agentSessionId, title } or, for several, { …, titles }
// Writes $PLUGIN_TEMP_DIR/result.json   { requestId, ok, branchId, branchIds | error }
// It never changes the original session, and makes no model call.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"

const run = promisify(execFile)
const dir = process.env.PLUGIN_TEMP_DIR
if (!dir) throw new Error("PLUGIN_TEMP_DIR is not set: the plugin starts this program.")

/** Which coding session a chat runs in, asked of the app itself. */
async function readBackend(agentSessionId) {
  const cli = join(homedir(), ".claude/skills/numicube/numicube-cli")
  if (!existsSync(cli)) throw new Error("The numicube skill for Claude Code is not installed.")
  const env = { ...process.env }
  // The app's default connection, not one inherited from a finished agent turn.
  delete env.NUMICUBE_DISCOVERY
  delete env.DQ_DISCOVERY
  const { stdout } = await run("sh", [cli, "run", "session.describe", JSON.stringify({ sessionId: agentSessionId })], {
    env, timeout: 20_000, maxBuffer: 8 * 1024 * 1024,
  })
  return JSON.parse(stdout).session?.backend
}

/** The Claude Agent SDK that ships inside the app. */
async function loadSdk() {
  const inside = process.execPath.indexOf(".app/")
  const apps = [...(inside < 0 ? [] : [process.execPath.slice(0, inside + 4)]), "/Applications/Numi Cube.app"]
  for (const app of apps) {
    const file = join(app, "Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs")
    if (existsSync(file)) return import(pathToFileURL(file).href)
  }
  throw new Error("The Claude SDK was not found inside the app.")
}

const { requestId, agentSessionId, title, titles = [title] } = JSON.parse(await readFile(join(dir, "request.json"), "utf8"))
let result
try {
  const backend = await readBackend(agentSessionId)
  if (backend?.kind !== "coding" || backend.codingAgent !== "claude-code") throw new Error("Only chats with Claude Code can be branched.")
  if (!backend.codingAgentSessionId) throw new Error("This chat has not started yet.")
  const { forkSession } = await loadSdk()
  const branchIds = []
  for (const each of titles) branchIds.push((await forkSession(backend.codingAgentSessionId, { title: each })).sessionId)
  result = { requestId, ok: true, branchId: branchIds[0], branchIds }
} catch (error) {
  result = { requestId, ok: false, error: String(error?.stderr || error?.message || error).slice(0, 400) }
}
const draft = join(dir, `result.${process.pid}.tmp`)
await writeFile(draft, JSON.stringify(result))
await rename(draft, join(dir, "result.json"))
