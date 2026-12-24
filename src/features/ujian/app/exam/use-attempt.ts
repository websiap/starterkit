// The exam page's one source of truth: what the server said last, what the participant did since, and when to send it.
import { useEffect, useMemo, useState } from 'react'
import type { AttemptPage, AttemptState, Violation } from '../../contract'
import { Offline, Refused, ask, messageOf } from './api'
import { forgetKept, merge, nextSave, readKept, retryIn, writeKept, type Kept, type Work } from './kept'

export type Snapshot = {
  page: AttemptPage | null; work: Work
  /** Shown instead of the exam: another device has it, it is not theirs, … */
  refused: { message: string; code: string } | null
  saving: 'saved' | 'device' | 'offline' | 'refused' | 'nowhere'
  /** The end by this device's clock. */
  ends: number
  finishing: boolean
}

class Attempt {
  #kept: Kept = { answers: {}, flags: {}, plays: {}, revision: 0, dirty: false, at: 0 }
  #snapshot: Snapshot = { page: null, work: this.#kept, refused: null, saving: 'saved', ends: 0, finishing: false }
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #due = Infinity
  #lastSent = Date.now()
  #sending: Promise<void> | null = null
  #stored = true
  #offline = false
  /** Saves in a row that the server did not take, for whatever reason. */
  #failures = 0
  #loads = 0
  #stopped = false

  constructor(readonly id: number) {}
  get = () => this.#snapshot
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener) } }
  #set(patch: Partial<Snapshot>) {
    const saving = !this.#kept.dirty ? 'saved' : !this.#stored ? 'nowhere' : this.#offline ? 'offline' : this.#failures ? 'refused' : 'device'
    this.#snapshot = { ...this.#snapshot, work: this.#kept, saving, ...patch }
    for (const listener of this.#listeners) listener()
  }
  #state(state: AttemptState) {
    const before = this.#snapshot.page
    if (!before) return
    this.#set({ page: { ...before, ...state }, ends: Date.now() + state.left })
    // Shown again after a pause or a lock that was there when the page opened: the questions were not sent then.
    if (state.status === 'submitted' || (state.status === 'active' && !state.paused && !before.paper)) void this.load()
  }

  load = async (): Promise<void> => {
    try {
      const page = await ask<AttemptPage>(`attempts/${this.id}`)
      if (this.#stopped) return
      this.#offline = false; this.#loads = 0
      if (page.status === 'submitted') { forgetKept(this.id); this.#kept = { ...this.#kept, dirty: false }; clearTimeout(this.#timer) }
      else if (page.paper) {
        // What was done on this page since it opened is newer than either copy.
        this.#kept = this.#snapshot.page?.paper ? this.#kept : merge(page, readKept(this.id))
        this.#stored = writeKept(this.id, this.#kept)
      }
      this.#set({ page: page.paper || !this.#snapshot.page?.paper ? page : { ...page, paper: this.#snapshot.page.paper }, ends: Date.now() + page.left, refused: null, finishing: false })
      if (this.#kept.dirty) this.#plan(Date.now() + (this.#failures ? retryIn(this.#failures) : 1000))
    } catch (error) {
      if (this.#stopped) return
      if (error instanceof Refused) return this.#set({ refused: { message: error.message, code: error.code } })
      this.#offline = true
      this.#set(this.#snapshot.page ? {} : { refused: { message: messageOf(error), code: 'offline' } })
      setTimeout(() => { if (!this.#stopped) void this.load() }, retryIn(++this.#loads))
    }
  }

  /** A change by the participant: on the device now, on the server within a minute. */
  change = (patch: Partial<Work>) => {
    this.#kept = { ...this.#kept, ...patch, dirty: true, at: Date.now() }
    this.#stored = writeKept(this.id, this.#kept)
    this.#set({})
    this.#plan(nextSave(Date.now(), this.#lastSent))
  }
  #plan(at: number) {
    if (at >= this.#due) return
    this.#due = at
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => { this.#due = Infinity; void this.send() }, Math.max(0, at - Date.now()))
  }
  /** The next save's body. The revision is written down first, so a reload never sends the same number twice. */
  #next(violation?: Violation) {
    this.#kept = { ...this.#kept, revision: Math.max(this.#kept.revision, this.#snapshot.page?.revision ?? 0) + 1, at: Date.now() }
    writeKept(this.id, this.#kept)
    const { revision, answers, flags, plays } = this.#kept
    return { revision, answers, flags, plays, ...(violation ? { violation } : {}) }
  }

  /** Sends now. `leaving`: the page may be gone before the answer, so the browser finishes the request by itself. */
  send = async (options: { violation?: Violation; leaving?: boolean } = {}): Promise<void> => {
    if (this.#sending && !options.leaving) await this.#sending
    const { page } = this.#snapshot
    if (this.#stopped || !page || page.status !== 'active' || (!this.#kept.dirty && !options.violation)) return
    clearTimeout(this.#timer); this.#due = Infinity
    const sent = this.#kept, body = this.#next(options.violation), small = JSON.stringify(body).length < 60_000 // the browser's limit for keepalive
    this.#lastSent = Date.now()
    const run = (async () => {
      try {
        const state = await ask<AttemptState>(`attempts/${this.id}`, 'PUT', body, options.leaving === true && small)
        this.#offline = false; this.#failures = 0
        if (this.#kept.answers === sent.answers && this.#kept.flags === sent.flags && this.#kept.plays === sent.plays) { this.#kept = { ...this.#kept, dirty: false }; writeKept(this.id, this.#kept) }
        this.#state(state)
      } catch (error) {
        this.#failures++
        this.#kept = { ...this.#kept, dirty: true }; writeKept(this.id, this.#kept)
        if (error instanceof Offline) {
          this.#offline = true
          this.#set({})
          return this.#plan(Date.now() + retryIn(this.#failures))
        }
        if (error instanceof Refused && error.code === 'device') return this.#set({ refused: { message: error.message, code: error.code } })
        await this.load() // submitted or locked meanwhile, or logged out; anything else is tried again, ever more slowly
      }
    })()
    this.#sending = run
    await run
    if (this.#sending === run) this.#sending = null
  }

  /** Hands in. Throws what the server refused, or `Offline`. */
  submit = async (): Promise<void> => {
    if (this.#sending) await this.#sending
    this.#set({ finishing: true })
    try {
      this.#state(await ask<AttemptState>(`attempts/${this.id}/submit`, 'POST', this.#next()))
      this.#kept = { ...this.#kept, dirty: false }
    } catch (error) {
      if (error instanceof Refused && ['submitted', 'locked', 'login'].includes(error.code)) return void await this.load()
      this.#set({ finishing: false })
      throw error
    }
  }
  /** The time is over: hand in what is here, again and again until the server answers. */
  timeUp = async (tries = 1): Promise<void> => {
    if (this.#stopped || this.#snapshot.finishing || this.#snapshot.page?.status !== 'active') return
    try { return await this.submit() } catch (error) { if (!(error instanceof Offline)) await this.load() }
    if (this.#stopped || this.#snapshot.page?.status !== 'active') return
    this.#set({ finishing: true })
    // The first ones fall inside the 30 seconds in which the server still takes answers.
    setTimeout(() => { this.#set({ finishing: false }); void this.timeUp(tries + 1) }, retryIn(tries) * (tries < 4 ? 0.3 : 1))
  }
  online = () => { if (this.#kept.dirty) this.#plan(Date.now() + Math.random() * 3000) }
  start() { this.#stopped = false; void this.load() }
  stop() { this.#stopped = true; clearTimeout(this.#timer) }
}

export function useAttempt(id: number): [Attempt, Snapshot] {
  const attempt = useMemo(() => new Attempt(id), [id]), [snapshot, setSnapshot] = useState(attempt.get)
  useEffect(() => {
    const off = attempt.subscribe(() => setSnapshot(attempt.get()))
    attempt.start()
    const hidden = () => { if (document.visibilityState === 'hidden') void attempt.send({ leaving: true }) }
    addEventListener('online', attempt.online); document.addEventListener('visibilitychange', hidden)
    return () => { off(); attempt.stop(); removeEventListener('online', attempt.online); document.removeEventListener('visibilitychange', hidden) }
  }, [attempt])
  return [attempt, snapshot]
}
