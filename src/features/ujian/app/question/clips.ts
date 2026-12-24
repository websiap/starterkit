// The audio clips of one page (SPEC 8). A clip is downloaded whole before it can be played. It belongs to the page and
// not to the question, so it plays on while somebody reads the next question of the same clip.
import { createContext, useContext, useSyncExternalStore } from 'react'

export type ClipState = { status: 'loading' | 'ready' | 'failed'; playing: boolean; time: number; duration: number }
const LOADING: ClipState = { status: 'loading', playing: false, time: 0, duration: 0 }

export class Clips {
  #players = new Map<string, { audio: HTMLAudioElement; source: string; limited: boolean }>()
  #states = new Map<string, ClipState>()
  #listeners = new Set<() => void>()
  #held: string[] = []
  #closed = false
  constructor(readonly url: (id: string) => string) {}

  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  state = (id: string) => this.#states.get(id) ?? LOADING
  #set(id: string, patch: Partial<ClipState>) { this.#states.set(id, { ...this.state(id), ...patch }); for (const listener of this.#listeners) listener() }

  load = async (id: string): Promise<void> => {
    const now = this.#states.get(id)
    if (now && now.status !== 'failed') return
    this.#set(id, LOADING)
    try {
      const response = await fetch(this.url(id))
      if (!response.ok) throw new Error(String(response.status))
      const source = URL.createObjectURL(await response.blob())
      if (this.#closed) return URL.revokeObjectURL(source)
      const audio = new Audio(source), player = { audio, source, limited: false }
      this.#players.set(id, player)
      audio.addEventListener('loadedmetadata', () => this.#set(id, { duration: Number.isFinite(audio.duration) ? audio.duration : 0 }))
      audio.addEventListener('timeupdate', () => this.#set(id, { time: audio.currentTime }))
      audio.addEventListener('ended', () => this.#set(id, { playing: false, time: 0 }))
      // A headset's button would pause a limited clip: it goes on, for everybody alike.
      audio.addEventListener('pause', () => { if (player.limited && !audio.ended && this.state(id).playing && !this.#held.includes(id)) void audio.play().catch(() => this.#set(id, { playing: false })) })
      this.#set(id, { status: 'ready' })
    } catch { if (!this.#closed) this.#set(id, { status: 'failed' }) }
  }
  /** Whether a clip plays now, so no second one starts over it. */
  get busy() { return [...this.#states.values()].some(state => state.playing) }
  /** Starts from the beginning when the clip has a limit. False when the browser refused: that play does not count. */
  play = async (id: string, limited: boolean): Promise<boolean> => {
    const player = this.#players.get(id)
    if (!player || this.busy) return false
    player.limited = limited
    if (limited) player.audio.currentTime = 0
    this.#set(id, { playing: true })
    try { await player.audio.play(); return true } catch { this.#set(id, { playing: false }); return false }
  }
  pause = (id: string) => { this.#set(id, { playing: false }); this.#players.get(id)?.audio.pause() }
  seek = (id: string, time: number) => { const player = this.#players.get(id); if (player) player.audio.currentTime = time; this.#set(id, { time }) }
  /** The exam is paused or locked: what plays waits, and goes on afterwards. */
  hold = () => { for (const [id, state] of this.#states) if (state.playing && !this.#held.includes(id)) { this.#held.push(id); this.#players.get(id)?.audio.pause() } }
  release = () => { const held = this.#held; this.#held = []; for (const id of held) void this.#players.get(id)?.audio.play().catch(() => this.#set(id, { playing: false })) }
  open = () => { this.#closed = false }
  close = () => {
    this.#closed = true
    for (const { audio, source, ...player } of this.#players.values()) { player.limited = false; audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(source) }
    this.#players.clear(); this.#states.clear(); this.#held = []
  }
}
export const ClipsContext = createContext<Clips | null>(null)
export function useClip(id: string): [Clips | null, ClipState, boolean] {
  const clips = useContext(ClipsContext)
  const state = useSyncExternalStore(clips?.subscribe ?? (() => () => {}), () => clips?.state(id) ?? LOADING)
  return [clips, state, clips?.busy ?? false]
}
