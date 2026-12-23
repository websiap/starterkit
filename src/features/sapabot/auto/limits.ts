// The limits of fixed replies (SPEC 7.7): quick repeats, two bots that answer each other, and the most in a day. Pure.
import { normalizeText } from './contract'
import { NEW_STATE, decide, type AutoContext, type AutoMessage, type AutoState, type Decision } from './decide'

const SAME_TEXT_MS = 5_000
const SAME_ENTRY_MS = 30_000
const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
export const MAX_PER_MINUTE = 10
/** This one sends the daily-limit text in place of the reply. */
export const LAST_OF_DAY = 100

/** What the agent keeps per conversation: the state of the menus, and what the limits need to know. */
export interface AutoMemory extends AutoState {
  /** The last text that got a fixed reply. */
  last: { text: string; ref: string; at: number } | null
  /** The entry whose keyword got the last fixed reply. Null once another fixed reply, such as a menu choice, came after it. */
  found: { ref: string; at: number } | null
  /** The times of the fixed replies of the last 24 hours. */
  sentAt: number[]
}
export const NEW_MEMORY: AutoMemory = { ...NEW_STATE, last: null, found: null, sentAt: [] }

export interface Answer extends Omit<Decision, 'state'> {
  state: AutoMemory
  /** Set when a fixed reply answers the message, or when it only repeats one that was answered: `auto_ref` of its row. */
  handledBy: string | null
  /** Too many fixed replies in a minute, or in a day. Nothing of the decision is sent. */
  limit: 'minute' | 'day' | null
}

export function answerWithin(message: AutoMessage, memory: AutoMemory, context: AutoContext): Answer {
  const { now } = context
  const silent = (handledBy: string, limit: Answer['limit'] = null): Answer => ({
    sends: [], toBuffer: false, callHuman: false, choice: null, matched: null, state: memory, handledBy, limit,
  })

  const text = message.press ?? (message.typed ? normalizeText(message.text) || message.text.trim() : '')
  if (!context.paused && text && memory.last?.text === text && now - memory.last.at < SAME_TEXT_MS) return silent(memory.last.ref)

  const decision = decide(message, memory, context)
  const state = { ...memory, ...decision.state }
  if (decision.sends.length === 0) return { ...decision, state, handledBy: null, limit: null }

  const { found } = memory
  if (decision.matched && found?.ref === decision.matched && now - found.at < SAME_ENTRY_MS) return silent(decision.matched)

  const ref = decision.choice?.ref ?? decision.sends[0]!.ref
  const sentAt = memory.sentAt.filter(at => now - at < DAY_MS)
  // The pause that follows closes an open menu, as every pause does.
  if (sentAt.filter(at => now - at < MINUTE_MS).length >= MAX_PER_MINUTE) return { ...silent(ref, 'minute'), state: { ...memory, menu: null } }
  if (sentAt.length + 1 >= LAST_OF_DAY) return { ...silent(ref, 'day'), state: { ...memory, menu: null } }

  return {
    ...decision,
    handledBy: ref,
    limit: null,
    state: {
      ...state,
      last: text ? { text, ref, at: now } : null,
      found: decision.matched ? { ref: decision.matched, at: now } : null,
      sentAt: [...sentAt, now],
    },
  }
}
