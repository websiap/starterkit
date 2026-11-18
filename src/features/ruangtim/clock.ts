// The scheduler's clock. Tests move it (`setClock`) to run a week of jobs in a second; everything else reads the
// real time. Runs inside the Durable Object (tests call `setClock` through runInDurableObject, the same isolate).
let override: (() => number) | null = null

export const clockNow = () => (override ? override() : Date.now())

/** Tests only: a fixed time (or a function), or null for the real clock. */
export function setClock(value: number | (() => number) | null) {
  override = value === null ? null : typeof value === 'number' ? () => value : value
}
