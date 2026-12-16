import { useSyncExternalStore } from 'react'

/** Serialize matching writes, not their UI. Removing a rejected entry exposes the next intent or the current read. */
export function pendingEdits<T>() {
  let edits: T[] = []
  const listeners = new Set<() => void>()
  const tails = new Map<string, Promise<unknown>>()
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }
  const snapshot = () => edits
  function update(next: T[]) {
    edits = next
    for (const listener of listeners) listener()
  }
  function run<R>(key: string, edit: T, save: () => Promise<R>, commit: (result: R) => void) {
    const previous = tails.get(key)
    update([...edits, edit])
    const result = (async () => {
      if (previous) await previous
      if (!edits.includes(edit)) return null
      const value = await save()
      if (!edits.includes(edit)) return null
      commit(value)
      return value
    })()
    const tail = result.then(settle, settle)
    tails.set(key, tail)
    function settle() {
      if (tails.get(key) === tail) tails.delete(key)
      if (edits.includes(edit)) update(edits.filter(entry => entry !== edit))
    }
    return result
  }
  function clear() { tails.clear(); update([]) }
  return { run, clear, snapshot, useEdits: () => useSyncExternalStore(subscribe, snapshot) }
}
