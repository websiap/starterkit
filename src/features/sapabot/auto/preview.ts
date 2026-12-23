// The preview on the page Balasan Otomatis (SPEC 7.8): the decision code of real messages, for a customer who exists only
// on the page. Nothing is stored or sent. The limits of 7.7 are left out, so staff can press as fast as they like. Pure.
import type { ChannelId } from '../contract'
import { isId, type AutoReply } from './contract'
import { NEW_STATE, decide, noAnswer, type AutoSend, type AutoState } from './decide'

/** What the page keeps between messages, in place of the agent. */
export interface PreviewState extends AutoState {
  /** The team was called: the bot is silent. */
  paused: boolean
}

export interface PreviewInput {
  channel: ChannelId
  text: string
  /** The `ref` of a pressed button. */
  press?: string
  /** Also use the entries that are switched off. */
  includeOff: boolean
  /** Null for the first message of a new customer. */
  state: PreviewState | null
}

export interface PreviewResult {
  sends: AutoSend[]
  /** What happens besides: the message goes on to the AI, or the team is called, or the team has the conversation already. */
  next: 'ai' | 'human' | 'paused' | null
  state: PreviewState
}

const CHANNELS: ChannelId[] = ['telegram', 'whatsapp', 'gowa']
const MAX_TEXT = 4096

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isIds = (value: unknown): value is number[] => Array.isArray(value) && value.length <= 100 && value.every(isId)

function parseState(value: unknown): PreviewState | null {
  if (!isRecord(value) || typeof value.paused !== 'boolean' || !Number.isFinite(value.aiUntil)) return null
  const { menu, paused } = value
  const state = { paused, aiUntil: value.aiUntil as number }
  if (menu === null) return { ...state, menu }
  if (!isRecord(menu) || !isIds(menu.path) || !isIds(menu.optionIds) || typeof menu.replied !== 'boolean' || !Number.isFinite(menu.expiresAt)) return null
  return { ...state, menu: { path: menu.path, optionIds: menu.optionIds, replied: menu.replied, expiresAt: menu.expiresAt as number } }
}

/** A message for the preview from a request body, or null. */
export function parsePreview(body: unknown): PreviewInput | null {
  if (!isRecord(body)) return null
  const { channel, text, press, includeOff } = body
  const state = body.state === null ? null : parseState(body.state)
  if (!CHANNELS.includes(channel as ChannelId) || typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return null
  if ((press !== undefined && typeof press !== 'string') || typeof includeOff !== 'boolean' || (body.state !== null && !state)) return null
  return { channel: channel as ChannelId, text: text.trim(), press, includeOff, state }
}

export function preview(
  { channel, text, press, state }: PreviewInput,
  context: { entries: AutoReply[]; escalationKeywords: string[]; hasAi: boolean; fallbackMessage: string; now: number },
): PreviewResult {
  const { hasAi, fallbackMessage } = context
  const before = state ?? { ...NEW_STATE, paused: false }
  if (before.paused) return { sends: [], next: 'paused', state: before }
  const decision = decide({ channel, text, typed: true, first: state === null, press }, before, { ...context, paused: false })
  const paused = decision.callHuman
  if (!decision.toBuffer) return { sends: decision.sends, next: paused ? 'human' : null, state: { ...decision.state, paused } }
  // The answer of the AI closes the menu.
  if (hasAi) return { sends: decision.sends, next: 'ai', state: { ...decision.state, menu: null, paused } }
  const answer = noAnswer(fallbackMessage, decision.state, context)
  return { sends: [...decision.sends, ...answer.sends], next: null, state: { ...answer.state, paused } }
}
