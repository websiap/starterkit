import { useEffect, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { CheerSummary, CheerTarget } from '../contract-tasks'
import { cachedMe } from './me'
import { pendingEdits } from './pending'
import { write } from './write'

type Intent = { target: string; content: string; on: boolean; name: string }
const queue = pendingEdits<Intent>()
const accepted = new Map<string, Intent>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }
let revision = 0
function notify() { revision++; for (const listener of listeners) listener() }
export function clearCheers() { accepted.clear(); queue.clear(); notify() }

function apply(rows: CheerSummary[], { content, on, name }: Intent) {
  const item = rows.find(row => row.content === content)
  if (!!item?.mine === on) return rows
  if (!item) return [...rows, { content, count: 1, mine: true, names: [name] }]
  if (!on && item.count === 1) return rows.filter(row => row !== item)
  const names = item.names.slice()
  if (on) names.push(name)
  else if (names.includes(name)) names.splice(names.indexOf(name), 1)
  return rows.map(row => row === item ? { ...row, names, count: row.count + (on ? 1 : -1), mine: on } : row)
}

export function useCheers(targetType: CheerTarget, targetId: number, confirmed: CheerSummary[]) {
  const target = `${targetType}:${targetId}`
  const pending = queue.useEdits()
  const version = useSyncExternalStore(subscribe, () => revision)
  let cheers = confirmed
  for (const intent of accepted.values()) if (intent.target === target) cheers = apply(cheers, intent)
  for (const intent of pending) if (intent.target === target) cheers = apply(cheers, intent)
  useEffect(() => {
    for (const [key, intent] of accepted) {
      if (intent.target === target && confirmed.some(row => row.content === intent.content && row.mine) === intent.on) accepted.delete(key)
    }
  }, [confirmed, target, version])
  function toggle(content: string) {
    const me = cachedMe()
    if (!me) return
    const on = !cheers.some(row => row.content === content && row.mine)
    const key = `${target}:${content}`
    const intent = { target, content, on, name: me.fullName }
    return queue.run(key, intent, () => write('/api/ruangtim/cheers', 'POST', { targetType, targetId, content, on }), () => {
      accepted.set(key, intent)
      notify()
    }).catch((error: unknown) => { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan apresiasi.'); return null })
  }
  return { cheers, toggle }
}
