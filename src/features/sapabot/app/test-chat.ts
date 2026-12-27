// The chat of Uji Bot. It lives outside the page, so that it is still there after a look at Pengaturan, and an answer
// that comes meanwhile is not lost. A reload or signing out ends it.
import { useSyncExternalStore } from 'react'
import { request } from '@/ui/shared'
import { MAX_PLAYGROUND_MESSAGES, type PlaygroundMessage, type PlaygroundResult } from '../contract'

interface Turn extends PlaygroundMessage {
  meta?: Omit<PlaygroundResult, 'reply'>
}
interface Chat {
  turns: Turn[]
  draft: string
  sending: boolean
  error: string | null
  /** The settings were saved after the last question. */
  outdated: boolean
}

const EMPTY: Chat = { turns: [], draft: '', sending: false, error: null, outdated: false }
let chat = EMPTY
const listeners = new Set<() => void>()
function update(changes: Partial<Chat>) {
  chat = { ...chat, ...changes }
  listeners.forEach(listener => listener())
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const currentChat = () => chat
export const useTestChat = () => useSyncExternalStore(subscribe, currentChat, currentChat)

export const write = (draft: string) => update({ draft })
export const restart = () => { if (!chat.sending) update(EMPTY) }
export const settingsSaved = () => { if (chat.turns.length) update({ outdated: true }) }

export async function send() {
  const { turns, draft, sending } = chat
  const text = draft.trim()
  if (!text || sending) return
  const next: Turn[] = [...turns, { role: 'user', content: text }]
  update({ turns: next, draft: '', error: null, sending: true, outdated: false })
  try {
    // The customer speaks first and last, so an odd number.
    const messages: PlaygroundMessage[] = next.slice(1 - MAX_PLAYGROUND_MESSAGES).map(({ role, content }) => ({ role, content }))
    const { reply, ...meta } = await request<PlaygroundResult>('/api/sapabot/playground', 'POST', { messages })
    update({ turns: [...next, { role: 'assistant', content: reply, meta }], sending: false })
  } catch (err) {
    // The question goes back into the box: two in a row without an answer would confuse the next one.
    update({ turns, draft: text, sending: false, error: err instanceof Error ? err.message : 'Gagal memanggil AI.' })
  }
}
