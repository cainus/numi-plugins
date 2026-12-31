// What the cards and the running plugin share. Cards keep the conversation; this keeps the moment.
import { useSyncExternalStore } from "react"

/** The running plugin of each open space, by its canvas element: { send(shapeId, text), stop, moveToTerminal }. */
export const runs = new WeakMap()

const notes = new Map()
const drafts = new Map()
const listeners = new Set()

/** The one line under a card's messages, such as "Working…"; null takes it away. */
export function setNote(shapeId, note) {
  if (note === null) notes.delete(shapeId)
  else notes.set(shapeId, note)
  for (const listener of listeners) listener()
}
const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useNote = (shapeId) => useSyncExternalStore(subscribe, () => notes.get(shapeId) ?? null)
/** Unsent words outlive a card that leaves the view. */
export { drafts }
