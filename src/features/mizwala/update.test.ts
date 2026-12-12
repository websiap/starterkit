import { describe, expect, it } from 'vitest'
import { buildTag, entryOf, reloadAllowed } from './tv/update'

describe('TV build update', () => {
  it('reads the hashed entry script of the page, not preloads or dev sources', () => {
    const page = '<head><link rel="modulepreload" href="/assets/chunk-Zz99Yy88.js"><script type="module" crossorigin src="/assets/entry-Ab12Cd34.js"></script></head>'
    expect(entryOf(page)).toBe('/assets/entry-Ab12Cd34.js')
    expect(entryOf('<script type="module" src="/src/features/mizwala/tv/entry.tsx"></script>')).toBeNull()
    expect(entryOf('<script src="/assets/old-Ab12Cd34.js"></script>')).toBeNull()
    expect(buildTag('/assets/entry-Ab12Cd34Ef.js')).toBe('Ab12Cd34')
    expect(buildTag(null)).toBeNull()
  })

  it('reloads once per build within 15 minutes, so a slow network cannot loop', () => {
    const at = 1_000_000
    expect(reloadAllowed(null, '/assets/b.js', at)).toBe(true)
    expect(reloadAllowed({ entry: '/assets/b.js', at }, '/assets/b.js', at + 60_000)).toBe(false)
    expect(reloadAllowed({ entry: '/assets/b.js', at }, '/assets/b.js', at + 16 * 60_000)).toBe(true)
    expect(reloadAllowed({ entry: '/assets/b.js', at }, '/assets/c.js', at + 60_000)).toBe(true)
  })
})
