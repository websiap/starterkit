// Which API answers the app keeps for offline reading (app/offline.ts), and how many of a kind: the most recently
// fetched win. Pure, tested in offline-keys.test.ts.
const GROUPS: { pattern: RegExp; group: (key: string) => string; max: number }[] = [
  { pattern: /^\/api\/ruangtim\/(me|people|home|rooms|conversations|tugas-saya)$/, group: key => key, max: 1 },
  { pattern: /^\/api\/ruangtim\/rooms\/\d+$/, group: () => 'room', max: 8 },
  { pattern: /^\/api\/ruangtim\/rooms\/\d+\/board$/, group: () => 'board', max: 3 },
  { pattern: /^\/api\/ruangtim\/conversations\/\d+\/messages$/, group: () => 'messages', max: 10 },
]

export function groupOf(key: string): { group: string; max: number } | null {
  const rule = GROUPS.find(rule => rule.pattern.test(key))
  return rule ? { group: rule.group(key), max: rule.max } : null
}

/** The keys of one group to delete after `key` was saved: all but the newest `max` (by `at`), never `key` itself. */
export function evicted(entries: readonly { key: string; at: number }[], key: string, max: number): string[] {
  return entries.filter(entry => entry.key !== key).sort((a, b) => b.at - a.at).slice(Math.max(0, max - 1)).map(entry => entry.key)
}
