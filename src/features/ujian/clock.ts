// Time in an exam (SPEC 8): the server decides, and a pause gives everybody exactly the time back. Pure; milliseconds.
import { GRACE_MS } from './contract'

export type SessionTimes = { starts_at: string; ends_at: string; paused_at: string | null; paused_seconds: number; closed_at: string | null }
export type AttemptTimes = { started_at: string; paused_before: number; extra_seconds: number }

/** How long the session has been paused so far, a running pause included. */
export const pausedMs = (session: SessionTimes, now: number) => session.paused_seconds * 1000 + (session.paused_at ? Math.max(0, now - Date.parse(session.paused_at)) : 0)
/** The session's end moves with its pauses. */
export const sessionEnd = (session: SessionTimes, now: number) => Date.parse(session.ends_at) + pausedMs(session, now)

export function phaseOf(session: SessionTimes, now: number): 'coming' | 'open' | 'done' {
  if (session.closed_at || now >= sessionEnd(session, now)) return 'done'
  return now < Date.parse(session.starts_at) ? 'coming' : 'open'
}

/** While the session is paused this moves along with `now`, so the time left stands still. */
export function deadlineOf(session: SessionTimes, attempt: AttemptTimes, minutes: number, now: number): number {
  const paused = pausedMs(session, now)
  const own = Date.parse(attempt.started_at) + minutes * 60_000 + paused - attempt.paused_before * 1000
  return Math.min(own, Date.parse(session.ends_at) + paused) + attempt.extra_seconds * 1000
}
export const isOver = (deadline: number, now: number) => now >= deadline
/** After this nothing is accepted any more, and the alarm submits. */
export const isFinal = (deadline: number, now: number) => now > deadline + GRACE_MS
