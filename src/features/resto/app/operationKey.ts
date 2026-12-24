import { useState } from 'react'

/**
 * Operation keys for writes that must not happen twice. The same request (a retry after a lost answer) keeps its key, so
 * the server replays the first result; a changed request gets a new one, instead of a "key already used" error that no
 * further try gets past. `done()` after a success: the same request made again is then a new operation.
 */
export function operationKeys() {
  let last: { request: string; key: string } | null = null
  return {
    for(request: unknown): string {
      const text = JSON.stringify(request)
      if (last?.request !== text) last = { request: text, key: crypto.randomUUID() }
      return last.key
    },
    done() { last = null },
  }
}

/** One set of keys for the life of a screen or dialog. */
export const useOperationKeys = () => useState(operationKeys)[0]
